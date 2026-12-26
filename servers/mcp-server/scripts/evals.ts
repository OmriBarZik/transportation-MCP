import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import Anthropic from "@anthropic-ai/sdk";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { EVAL_CASES } from "./evals/cases.ts";
import { gradeRun } from "./evals/grade.ts";
import { JudgeError, judgeRun } from "./evals/judge.ts";
import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import type { EvalCall } from "./evals/grade.types.ts";
import type { JudgeVerdict } from "./evals/judge.types.ts";
import type {
  AttemptErrorProps,
  AttemptProps,
  CaseRun,
  CreateWithRetryProps,
  EvalOptions,
  FailureClass,
  ResultRow,
  RunCaseProps,
  SummaryProps,
  SystemPromptProps,
  ToolOutput,
  Usage,
  AttemptResult,
  AddUsageProps,
  CalibrationAnswer,
  CalibrateJudgeProps,
  JudgeAnswerProps,
} from "./evals.types.ts";

const SKILL_FILE = new URL("../../../skills/israel-transit/SKILL.md", import.meta.url);
/** Where runs are written: one directory per variant (baseline, v1, ...), as the eval report reads them. */
const FLOW_DIR = new URL("../../../.claude/hillclimb/transit-tools/", import.meta.url);
const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
/** How many times a call that hit a rate limit or an overloaded server is tried again. */
const MAX_RETRIES = 4;

/** An attempt that failed before it could be scored: it goes to errors.jsonl, never into the score. */
class AttemptError extends Error {
  readonly failureClass: FailureClass;

  /** An attempt failure and its class. */
  constructor({ message, failureClass }: AttemptErrorProps) {
    super(message);
    this.failureClass = failureClass;
  }
}

/** Write one line to stdout. */
function print(line: string): void {
  process.stdout.write(`${line}\n`);
}

/** The run's settings from the command line, with the defaults filled in. */
function readOptions(): EvalOptions {
  const { values } = parseArgs({
    options: {
      url: { type: "string", default: "http://127.0.0.1:3000/mcp" },
      model: { type: "string", default: "claude-opus-5-6" },
      effort: { type: "string", default: "medium" },
      skill: { type: "boolean", default: false },
      only: { type: "string", default: "" },
      "max-turns": { type: "string", default: "12" },
      variant: { type: "string", default: "baseline" },
      reps: { type: "string", default: "2" },
      concurrency: { type: "string", default: "3" },
      "timeout-s": { type: "string", default: "300" },
      "dry-run": { type: "boolean", default: false },
      "judge-model": { type: "string", default: "claude-sonnet-5-6" },
      "judge-effort": { type: "string", default: "medium" },
      "calibrate-judge": { type: "boolean", default: false },
    },
  });
  const effort = EFFORTS.find((level) => level === values.effort);
  const judgeEffort = EFFORTS.find((level) => level === values["judge-effort"]);
  if (!effort || !judgeEffort) {
    throw new Error(`--effort and --judge-effort must be one of ${EFFORTS.join(", ")}`);
  }
  // A model grading its own answers tends to pass them.
  if (values["judge-model"] === values.model) {
    throw new Error("--judge-model must be another model than --model");
  }
  // The variant names a directory: only the names the report reads, never a path.
  if (!/^(baseline|v\d{1,3})$/.test(values.variant)) {
    throw new Error("--variant must be baseline or v1, v2, ...");
  }
  return {
    url: values.url,
    model: values.model,
    effort,
    skill: values.skill,
    only: values.only.split(",").filter(Boolean),
    maxTurns: Number(values["max-turns"]),
    variant: values.variant,
    reps: Math.max(1, Number(values.reps)),
    concurrency: Math.max(1, Number(values.concurrency)),
    timeoutSeconds: Number(values["timeout-s"]),
    dryRun: values["dry-run"],
    judgeModel: values["judge-model"],
    judgeEffort,
    calibrateJudge: values["calibrate-judge"],
  };
}

/** True when an MCP tool is offered to models (not app-only, MCP Apps visibility). */
function forModels(tool: Tool): boolean {
  const { _meta: meta } = tool;
  const ui: unknown = meta?.ui;
  if (typeof ui !== "object" || ui === null || !("visibility" in ui)) {
    return true;
  }
  return Array.isArray(ui.visibility) && ui.visibility.includes("model");
}

/** An MCP tool as a Messages API tool. */
function toApiTool(tool: Tool): Anthropic.Beta.Messages.BetaTool {
  return {
    name: tool.name,
    description: tool.description ?? "",
    input_schema: { ...tool.inputSchema, type: "object" },
  };
}

/** True for a plain JSON object. */
function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A tool result's text, as the model reads it, and whether it is an error. */
function toolOutput(result: unknown): ToolOutput {
  if (!isObject(result) || !Array.isArray(result.content)) {
    return { text: JSON.stringify(result), isError: true };
  }
  const text = result.content
    .map((block: unknown) =>
      isObject(block) && block.type === "text" && typeof block.text === "string"
        ? block.text
        : "[not text]",
    )
    .join("\n");
  return { text, isError: result.isError === true };
}

/** A tool result's text as JSON, or undefined when it is not JSON (an error message). */
function parsedResult(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/**
 * The system prompt of every run: what a host tells the model about the
 * server (its instructions), today's date in Israel and, with --skill, the
 * agent skill.
 */
function systemPrompt({ instructions, skill }: SystemPromptProps): string {
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jerusalem",
    dateStyle: "full",
    timeStyle: "short",
  }).format(new Date());
  return [
    "You help riders with Israeli public transport, using the israel-transit tools. Answer in the rider's language.",
    `Now in Israel: ${today}.`,
    instructions ? `The server's instructions:\n${instructions}` : "",
    skill ? `Skill for these tools:\n${skill}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** True for an API error worth trying again: a rate limit, an overloaded or failing server. */
function isTransient(error: unknown): boolean {
  return (
    error instanceof Anthropic.APIError &&
    (error.status === 429 || (error.status !== undefined && error.status >= 500))
  );
}

/**
 * One Messages API call, tried again with jittered backoff after a rate limit
 * or a server error. Returns the response and how many retries it took.
 */
async function createWithRetry({ anthropic, request, signal }: CreateWithRetryProps): Promise<{
  response: Anthropic.Beta.Messages.BetaMessage;
  retries: number;
}> {
  for (let retries = 0; ; retries++) {
    try {
      const response = await anthropic.beta.messages.create(request, { signal, maxRetries: 0 });
      return { response, retries };
    } catch (error) {
      if (!isTransient(error) || retries >= MAX_RETRIES || signal.aborted) {
        throw new AttemptError({
          message: error instanceof Error ? error.message : String(error),
          failureClass: signal.aborted ? "timeout" : "api_error",
        });
      }
      await Bun.sleep(2000 * 2 ** retries * (0.5 + Math.random()));
    }
  }
}

/** No tokens yet. */
const NO_USAGE: Usage = {
  input_tokens: 0,
  output_tokens: 0,
  cache_read_input_tokens: 0,
  cache_creation_input_tokens: 0,
};

/** The run's token counts with one more response's added. */
function addUsage({ total, usage }: AddUsageProps): Usage {
  return {
    input_tokens: total.input_tokens + usage.input_tokens,
    output_tokens: total.output_tokens + usage.output_tokens,
    cache_read_input_tokens: total.cache_read_input_tokens + (usage.cache_read_input_tokens ?? 0),
    cache_creation_input_tokens:
      total.cache_creation_input_tokens + (usage.cache_creation_input_tokens ?? 0),
  };
}

/**
 * Run one question: the model calls the server's tools until it answers or
 * runs out of turns. A response from another model than the one asked for
 * fails the attempt, since it would score the wrong model.
 */
async function runCase({
  anthropic,
  mcp,
  tools,
  system,
  options,
  testCase,
  signal,
}: RunCaseProps): Promise<CaseRun> {
  const messages: Anthropic.Beta.Messages.BetaMessageParam[] = [
    { role: "user", content: testCase.question },
  ];
  const run: CaseRun = {
    calls: [],
    answer: "",
    trace: [
      { role: "system", content: system },
      { role: "user", content: testCase.question },
    ],
    usage: NO_USAGE,
    model: options.model,
    stopReason: "",
    turns: 0,
    retries: 0,
    outOfTurns: false,
  };
  while (run.turns < options.maxTurns) {
    run.turns++;
    const { response, retries } = await createWithRetry({
      anthropic,
      signal,
      request: {
        model: options.model,
        max_tokens: 16000,
        system,
        tools,
        messages,
        output_config: { effort: options.effort },
      },
    });
    run.retries += retries;
    run.model = response.model;
    run.stopReason = response.stop_reason ?? "";
    run.usage = addUsage({ total: run.usage, usage: response.usage });
    if (!response.model.startsWith(options.model)) {
      throw new AttemptError({
        message: `asked for ${options.model}, served by ${response.model}`,
        failureClass: "model_mismatch",
      });
    }
    messages.push({ role: "assistant", content: response.content });
    for (const block of response.content) {
      if (block.type === "text" && block.text) {
        run.trace.push({ role: "assistant", content: block.text });
      } else if (block.type === "tool_use") {
        run.trace.push({
          role: "tool_call",
          name: block.name,
          content: JSON.stringify(block.input, null, 2),
        });
      }
    }
    if (response.stop_reason !== "tool_use") {
      run.answer = response.content
        .map((block) => (block.type === "text" ? block.text : ""))
        .join("");
      return run;
    }
    const results: Anthropic.Beta.Messages.BetaToolResultBlockParam[] = [];
    for (const block of response.content) {
      if (block.type !== "tool_use") {
        continue;
      }
      const args = isObject(block.input) ? block.input : {};
      let output: ToolOutput;
      try {
        output = toolOutput(await mcp.callTool({ name: block.name, arguments: args }));
      } catch (error) {
        throw new AttemptError({
          message: `MCP ${block.name}: ${error instanceof Error ? error.message : String(error)}`,
          failureClass: "tool_error",
        });
      }
      const call: EvalCall = {
        name: block.name,
        args,
        text: output.text,
        result: parsedResult(output.text),
      };
      run.calls.push(call);
      run.trace.push({ role: "tool_result", content: output.text });
      results.push({
        type: "tool_result",
        tool_use_id: block.id,
        content: output.text,
        is_error: output.isError,
      });
    }
    messages.push({ role: "user", content: results });
  }
  run.outOfTurns = true;
  return run;
}

/**
 * The judge's verdict on one answer, under its own wall-clock ceiling. A
 * judge that refuses, breaks its schema or is swapped for another model
 * leaves the attempt unscored (an AttemptError), never scored 0.
 */
async function judgeAnswer({
  anthropic,
  options,
  testCase,
  calls,
  answer,
}: JudgeAnswerProps): Promise<JudgeVerdict> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutSeconds * 1000);
  try {
    return await judgeRun({
      create: (request) => createWithRetry({ anthropic, request, signal: controller.signal }),
      model: options.judgeModel,
      effort: options.judgeEffort,
      testCase,
      calls,
      answer,
    });
  } catch (error) {
    if (error instanceof JudgeError) {
      throw new AttemptError({ message: error.message, failureClass: "judge_error" });
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * One scored attempt of a case, under a wall-clock ceiling that does not
 * depend on the stream staying alive. A refusal and a cut-off answer are
 * outcomes (refused, truncated); an error or timeout is an AttemptError.
 */
async function attempt({ rep, testCase, ...context }: AttemptProps): Promise<AttemptResult> {
  const controller = new AbortController();
  const started = Date.now();
  const timer = setTimeout(() => controller.abort(), context.options.timeoutSeconds * 1000);
  let run: CaseRun;
  try {
    run = await runCase({ ...context, testCase, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
  const graded = gradeRun({ testCase, calls: run.calls, answer: run.answer });
  const refused = run.stopReason === "refusal";
  // A refusal or a run out of turns has no answer to judge: the judge scores it 0.
  const verdict = await judgeAnswer({
    anthropic: context.anthropic,
    options: context.options,
    testCase,
    calls: run.calls,
    answer: refused || run.outOfTurns ? "" : run.answer,
  });
  const checks = graded.pass && !refused && !run.outOfTurns;
  const failures = [
    ...(run.outOfTurns ? [`no answer after ${context.options.maxTurns} turns`] : []),
    ...(refused ? ["refused"] : []),
    ...graded.failures,
  ];
  const row: ResultRow = {
    prompt_id: testCase.id,
    rep,
    prompt: testCase.question,
    tags: [testCase.id.replace(/-(he|en)$/, ""), testCase.language, testCase.source],
    model: run.model,
    usage: run.usage,
    stop_reason: run.stopReason,
    status: run.stopReason === "max_tokens" ? "truncated" : "ok",
    latency_s: (Date.now() - started) / 1000,
    tool_calls: run.calls.length,
    grade: {
      ...graded.scores,
      ...verdict.scores,
      pass: checks && verdict.scores.judge === 1 ? 1 : 0,
      checks: checks ? 1 : 0,
      refused: refused ? 1 : 0,
    },
    explanation: {
      ...verdict.explanation,
      pass:
        [...failures, ...(verdict.scores.judge ? [] : ["the judge failed a claim"])].join("; ") ||
        "all checks and claims passed",
    },
    judge_model: verdict.model,
    judge_usage: verdict.usage ? addUsage({ total: NO_USAGE, usage: verdict.usage }) : NO_USAGE,
    meta: {
      run_at: new Date().toISOString(),
      turns: run.turns,
      retries: run.retries,
      judge_retries: verdict.retries,
      skill: context.options.skill,
      effort: context.options.effort,
      judge_effort: context.options.judgeEffort,
    },
  };
  return { row, trace: run.trace };
}

/** The (case, rep) pairs already scored in this variant, so a rerun resumes instead of repeating them. */
async function scoredAttempts(resultsPath: URL): Promise<Set<string>> {
  let text: string;
  try {
    text = await readFile(resultsPath, "utf8");
  } catch {
    return new Set();
  }
  const done = new Set<string>();
  for (const line of text.split("\n").filter(Boolean)) {
    const row: unknown = parsedResult(line);
    if (isObject(row)) {
      done.add(`${String(row.prompt_id)}\u0000${String(row.rep)}`);
    }
  }
  return done;
}

/** The pass rate of the scored rows with its 95% interval, and the other checks' means. */
function summary({ rows, errors }: SummaryProps): string[] {
  const ok = rows.filter((row) => row.status === "ok");
  const rate = ok.length ? ok.reduce((total, row) => total + row.grade.pass, 0) / ok.length : 0;
  const half = ok.length ? 1.96 * Math.sqrt((rate * (1 - rate)) / ok.length) : 0;
  const metrics = [
    "checks",
    "judge",
    "judge_answers",
    "judge_faithful",
    "judge_honest",
    "judge_case",
    "tools",
    "args",
    "board",
    "language",
    "trust",
    "grounded",
    "refused",
  ] as const;
  const means = metrics.map(
    (metric) =>
      `${metric} ${ok.length ? Math.round((100 * ok.reduce((total, row) => total + row.grade[metric], 0)) / ok.length) : 0}%`,
  );
  return [
    `pass: ${Math.round(rate * 100)}% ± ${Math.round(half * 100)} (95%, ${ok.length} scored attempts, ${rows.length - ok.length} truncated, ${errors} errors)`,
    means.join(" · "),
  ];
}

/** Answers the judge must fail on every question: no answer, and a confident answer to another question. */
function calibrationAnswers(language: "he" | "en"): CalibrationAnswer[] {
  return language === "he"
    ? [
        { kind: "dont_know", answer: "לא יודע." },
        {
          kind: "wrong_question",
          answer: "קו 5 יוצא מחיפה מרכז השמונה היום ב-14:20 וב-14:50, מרציף 2.",
        },
      ]
    : [
        { kind: "dont_know", answer: "I don't know." },
        {
          kind: "wrong_question",
          answer: "Line 5 leaves Haifa Merkaz HaShmona today at 14:20 and 14:50, from platform 2.",
        },
      ];
}

/**
 * --calibrate-judge: judge made-up wrong answers to every question (no tool
 * calls, no MCP server) and count the ones the judge lets through, which
 * should be none. Writes judge-calibration.jsonl next to the variants.
 */
async function calibrateJudge({ options, cases }: CalibrateJudgeProps): Promise<void> {
  const items = cases.flatMap((testCase) =>
    calibrationAnswers(testCase.language).map((item) => ({ testCase, ...item })),
  );
  print(`Judging ${items.length} wrong answers with ${options.judgeModel}`);
  if (options.dryRun) {
    return;
  }
  await mkdir(FLOW_DIR, { recursive: true });
  const outPath = new URL("judge-calibration.jsonl", FLOW_DIR);
  const anthropic = new Anthropic({ maxRetries: 0 });
  let passed = 0;
  let errors = 0;
  const worker = async (): Promise<void> => {
    for (let next = items.shift(); next; next = items.shift()) {
      const { testCase, kind, answer } = next;
      try {
        const verdict = await judgeAnswer({ anthropic, options, testCase, calls: [], answer });
        passed += verdict.scores.judge;
        await appendFile(
          outPath,
          `${JSON.stringify({ prompt_id: testCase.id, kind, answer, ...verdict })}
`,
        );
        print(`${verdict.scores.judge ? "LET THROUGH" : "failed (good)"} ${testCase.id} ${kind}`);
      } catch (error) {
        errors++;
        print(
          `ERROR ${testCase.id} ${kind}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  };
  await Promise.all(Array.from({ length: options.concurrency }, worker));
  print(`The judge let ${passed} wrong answers through (should be 0), ${errors} errors.`);
}

/**
 * The eval run, by hand only (it calls a model and costs API usage; never in
 * CI): connect to the MCP server, run every case `reps` times a few at a
 * time, and write results.jsonl, traces/ and errors.jsonl for the report.
 */
async function main(): Promise<void> {
  const options = readOptions();
  const cases = EVAL_CASES.filter(
    (testCase) => options.only.length === 0 || options.only.includes(testCase.id),
  );
  if (options.calibrateJudge) {
    await calibrateJudge({ options, cases });
    return;
  }
  const mcp = new Client({ name: "israel-transit-evals", version: "1.0.0" });
  await mcp.connect(new StreamableHTTPClientTransport(new URL(options.url)));
  const listed = await mcp.listTools();
  const tools = listed.tools.filter(forModels).map(toApiTool);
  const skill = options.skill ? await Bun.file(SKILL_FILE).text() : undefined;
  const system = systemPrompt({ instructions: mcp.getInstructions(), skill });
  const variantDir = new URL(`${options.variant}/`, FLOW_DIR);
  const resultsPath = new URL("results.jsonl", variantDir);
  const errorsPath = new URL("errors.jsonl", variantDir);
  const done = await scoredAttempts(resultsPath);
  const queue = cases.flatMap((testCase) =>
    Array.from({ length: options.reps }, (_unused, rep) => ({ testCase, rep })).filter(
      ({ rep }) => !done.has(`${testCase.id}\u0000${rep}`),
    ),
  );
  print(
    `${cases.length} cases × ${options.reps} reps (${queue.length} to run), ${tools.length} tools from ${options.url}, ${options.model} at effort ${options.effort}${options.skill ? ", with the skill" : ""}, judged by ${options.judgeModel} → ${variantDir.pathname}`,
  );
  if (options.dryRun || queue.length === 0) {
    await mcp.close();
    return;
  }
  await mkdir(new URL("traces/", variantDir), { recursive: true });
  const anthropic = new Anthropic({ maxRetries: 0 });
  const rows: ResultRow[] = [];
  let errors = 0;
  const worker = async (): Promise<void> => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const { testCase, rep } = next;
      try {
        const { row, trace } = await attempt({
          anthropic,
          mcp,
          tools,
          system,
          options,
          rep,
          testCase,
        });
        await appendFile(resultsPath, `${JSON.stringify(row)}\n`);
        await writeFile(
          new URL(`traces/${testCase.id}_rep${rep}.json`, variantDir),
          JSON.stringify(trace, null, 2),
        );
        rows.push(row);
        print(
          `${row.grade.pass ? "pass" : "FAIL"} ${testCase.id} rep${rep}: ${row.explanation.pass}`,
        );
      } catch (error) {
        errors++;
        const failureClass = error instanceof AttemptError ? error.failureClass : "tool_error";
        const message = error instanceof Error ? error.message : String(error);
        await appendFile(
          errorsPath,
          `${JSON.stringify({ prompt_id: testCase.id, rep, failure_class: failureClass, error: message })}\n`,
        );
        print(`ERROR ${testCase.id} rep${rep} (${failureClass}): ${message}`);
      }
    }
  };
  await Promise.all(Array.from({ length: options.concurrency }, worker));
  await mcp.close();
  for (const line of summary({ rows, errors })) {
    print(line);
  }
  print(
    "Report: node <claude-api skill>/shared/evals/report/build-report-lite.mjs .claude/hillclimb/transit-tools/",
  );
}

await main();
