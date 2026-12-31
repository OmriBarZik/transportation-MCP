import { mkdir, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import Anthropic from "@anthropic-ai/sdk";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { answerRequest } from "./evals/answer.ts";
import { EVAL_CASES } from "./evals/cases.ts";
import { gradeRun } from "./evals/grade.ts";
import { judgeInBatch, openBatches } from "./evals/judge-batch.ts";
import { JudgeError, judgeRun, noAnswer } from "./evals/judge.ts";
import { AttemptError, withRetry } from "./evals/retry.ts";
import { appendLine, attemptKey, readLines, resultRow, savedAnswer } from "./evals/rows.ts";
import { addUsage, NO_USAGE, usageLine } from "./evals/usage.ts";
import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import type { EvalCall } from "./evals/grade.types.ts";
import type { JudgeItem } from "./evals/judge-batch.types.ts";
import type { JudgeVerdict } from "./evals/judge.types.ts";
import type { FailureClass } from "./evals/retry.types.ts";
import type { ResultRow } from "./evals/rows.types.ts";
import type {
  AnswerCaseProps,
  AnsweredCase,
  AskAllProps,
  CalibrateJudgeProps,
  CalibrationAnswer,
  CaseRun,
  Connection,
  EvalOptions,
  JudgeAllProps,
  JudgeAnswerProps,
  JudgeNowProps,
  JudgeSavedProps,
  RunCaseProps,
  RunEvalsProps,
  SavedItem,
  ScoredRowProps,
  SummaryProps,
  SystemPromptProps,
  ToolOutput,
} from "./evals.types.ts";

const SKILL_FILE = new URL("../../../skills/israel-transit/SKILL.md", import.meta.url);
/** Where runs are written: one directory per variant (baseline, v1, ...), as the eval report reads them. */
const FLOW_DIR = new URL("../../../.claude/hillclimb/transit-tools/", import.meta.url);
const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
/** What the judge's tokens cost, for the summary. */
const JUDGE_TIERS = [
  { tier: "batch", label: "judge, in batches at half price" },
  { tier: "standard", label: "judge, right away at full price" },
] as const;

/** Write one line to stdout. */
function printLine(line: string): void {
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
      "judge-now": { type: "boolean", default: false },
      "judge-only": { type: "boolean", default: false },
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
    judgeNow: values["judge-now"],
    judgeOnly: values["judge-only"],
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

/**
 * Run one question: the model calls the server's tools until it answers or
 * runs out of turns. A response from another model than the one asked for
 * fails the attempt, since it would score the wrong model.
 */
export async function runCase({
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
    const request = answerRequest({
      model: options.model,
      effort: options.effort,
      system,
      tools,
      messages,
    });
    const { response, retries } = await withRetry({
      send: () => anthropic.beta.messages.create(request, { signal, maxRetries: 0 }),
      signal,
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
 * Ask the model one question and score its answer with the code checks, under
 * a wall-clock ceiling that does not depend on the stream staying alive. A
 * refusal and a cut-off answer are outcomes (refused, truncated); an error or
 * timeout is an AttemptError.
 */
async function answerCase({ rep, testCase, ...context }: AnswerCaseProps): Promise<AnsweredCase> {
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
  const checks = graded.pass && !refused && !run.outOfTurns ? 1 : 0;
  return {
    trace: run.trace,
    saved: {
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
      grade: { ...graded.scores, pass: checks, checks, refused: refused ? 1 : 0 },
      failures: [
        ...(run.outOfTurns ? [`no answer after ${context.options.maxTurns} turns`] : []),
        ...(refused ? ["refused"] : []),
        ...graded.failures,
      ],
      answer: refused || run.outOfTurns ? "" : run.answer,
      calls: run.calls.map(({ name, args, text = "" }) => ({ name, args, text })),
      meta: {
        run_at: new Date().toISOString(),
        turns: run.turns,
        retries: run.retries,
        skill: context.options.skill,
        effort: context.options.effort,
      },
    },
  };
}

/** The row of a saved answer and the judge's verdict on it: a pass needs the code checks and the judge both. */
function scoredRow({ saved, verdict, effort, tier }: ScoredRowProps): ResultRow {
  const { answer: _answer, calls: _calls, failures, ...attempt } = saved;
  const judged = verdict.scores.judge === 1;
  return {
    ...attempt,
    grade: {
      ...attempt.grade,
      ...verdict.scores,
      pass: attempt.grade.checks === 1 && judged ? 1 : 0,
    },
    explanation: {
      ...verdict.explanation,
      pass:
        [...failures, ...(judged ? [] : ["the judge failed a claim"])].join("; ") ||
        "all checks and claims passed",
    },
    judge_model: verdict.model,
    judge_usage: verdict.usage ? addUsage({ total: NO_USAGE, usage: verdict.usage }) : NO_USAGE,
    meta: {
      ...attempt.meta,
      judge_retries: verdict.retries,
      judge_effort: effort,
      judge_tier: tier,
    },
  };
}

/**
 * The judge's verdict on one answer right away, at full price, under its own
 * wall-clock ceiling. A judge that refuses, breaks its schema or is swapped
 * for another model leaves the attempt unscored (an AttemptError), never
 * scored 0.
 */
async function judgeAnswer({ anthropic, options, item }: JudgeAnswerProps): Promise<JudgeVerdict> {
  const signal = AbortSignal.timeout(options.timeoutSeconds * 1000);
  try {
    return await judgeRun({
      create: (request) =>
        withRetry({
          send: () => anthropic.messages.create(request, { signal, maxRetries: 0 }),
          signal,
        }),
      model: options.judgeModel,
      effort: options.judgeEffort,
      testCase: item.testCase,
      calls: item.calls,
      answer: item.answer,
    });
  } catch (error) {
    if (error instanceof JudgeError) {
      throw new AttemptError({ message: error.message, failureClass: "judge_error" });
    }
    throw error;
  }
}

/** The class and the words of a failed attempt. */
function failureOf(error: unknown): { failureClass: FailureClass; message: string } {
  return {
    failureClass: error instanceof AttemptError ? error.failureClass : "tool_error",
    message: error instanceof Error ? error.message : String(error),
  };
}

/** Judge answers right away, a few at a time (--judge-now). */
async function judgeNow<Item extends JudgeItem>({
  anthropic,
  options,
  items,
  onVerdict,
  onFailure,
}: JudgeNowProps<Item>): Promise<void> {
  const queue = [...items];
  const worker = async (): Promise<void> => {
    for (let item = queue.shift(); item; item = queue.shift()) {
      let verdict: JudgeVerdict;
      try {
        verdict = await judgeAnswer({ anthropic, options, item });
      } catch (error) {
        await onFailure({ item, ...failureOf(error) });
        continue;
      }
      await onVerdict({ item, verdict, effort: options.judgeEffort });
    }
  };
  await Promise.all(Array.from({ length: options.concurrency }, worker));
}

/**
 * Get a verdict on every answer: in one batch at half price, or right away
 * with --judge-now. Right away leaves out the answers that an open batch
 * already holds, since those are paid for.
 */
async function judgeAll<Item extends JudgeItem>({
  anthropic,
  options,
  items,
  log,
  print,
  sleep,
  ...outcomes
}: JudgeAllProps<Item>): Promise<void> {
  if (!options.judgeNow) {
    await judgeInBatch({
      anthropic,
      log,
      items,
      model: options.judgeModel,
      effort: options.judgeEffort,
      print,
      sleep,
      ...outcomes,
    });
    return;
  }
  const held = new Set((await openBatches(log)).flatMap((batch) => batch.keys));
  const free = items.filter((item) => !held.has(item.key));
  if (free.length < items.length) {
    print(
      `${items.length - free.length} answers are already in a batch: run without --judge-now to read their verdicts`,
    );
  }
  await judgeNow({ anthropic, options, items: free, ...outcomes });
}

/**
 * The pass rate of the scored rows with its 95% interval, the other checks'
 * means, how many answers have no verdict yet, and the tokens used.
 */
function summary({ rows, waiting, errors }: SummaryProps): string[] {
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
    ...(waiting
      ? [`${waiting} more answers have no verdict yet: run again with --judge-only`]
      : []),
    usageLine({ label: "answers", usages: rows.map((row) => row.usage) }),
    ...JUDGE_TIERS.flatMap(({ tier, label }) => {
      const usages = rows
        .filter((row) => row.meta.judge_tier === tier)
        .map((row) => row.judge_usage);
      return usages.length ? [usageLine({ label, usages })] : [];
    }),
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
export async function calibrateJudge({
  options,
  cases,
  anthropic,
  flowDir,
  print,
  sleep,
}: CalibrateJudgeProps): Promise<void> {
  const items = cases.flatMap((testCase) =>
    calibrationAnswers(testCase.language).map(({ kind, answer }) => ({
      key: `${testCase.id}_${kind}`,
      testCase,
      kind,
      calls: [],
      answer,
    })),
  );
  print(
    `Judging ${items.length} wrong answers with ${options.judgeModel}${options.judgeNow ? "" : " in one batch. You can stop this run: the same command reads the verdicts later"}`,
  );
  if (options.dryRun) {
    return;
  }
  await mkdir(flowDir, { recursive: true });
  const path = new URL("judge-calibration.jsonl", flowDir);
  let passed = 0;
  let errors = 0;
  await judgeAll({
    anthropic,
    options,
    items,
    log: new URL("judge-calibration-batches.jsonl", flowDir),
    print,
    sleep,
    onVerdict: async ({ item: { testCase, kind, answer }, verdict }) => {
      passed += verdict.scores.judge;
      await appendLine({ path, row: { prompt_id: testCase.id, kind, answer, ...verdict } });
      print(`${verdict.scores.judge ? "LET THROUGH" : "failed (good)"} ${testCase.id} ${kind}`);
    },
    onFailure: ({ item, message }) => {
      errors++;
      print(`ERROR ${item.testCase.id} ${item.kind}: ${message}`);
      return Promise.resolve();
    },
  });
  print(`The judge let ${passed} wrong answers through (should be 0), ${errors} errors.`);
}

/** Connect to the MCP server and get what every attempt needs of it. */
async function connect(options: EvalOptions): Promise<Connection> {
  const mcp = new Client({ name: "israel-transit-evals", version: "1.0.0" });
  await mcp.connect(new StreamableHTTPClientTransport(new URL(options.url)));
  const listed = await mcp.listTools();
  const skill = options.skill ? await Bun.file(SKILL_FILE).text() : undefined;
  return {
    mcp,
    tools: listed.tools.filter(forModels).map(toApiTool),
    system: systemPrompt({ instructions: mcp.getInstructions(), skill }),
  };
}

/**
 * Ask every question in the queue, a few at a time. Each answer is saved
 * the moment it comes, before the judge reads it.
 */
async function askAll({
  queue,
  variantDir,
  onFailure,
  print,
  ...context
}: AskAllProps): Promise<void> {
  const worker = async (): Promise<void> => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const { testCase, rep } = next;
      let answered: AnsweredCase;
      try {
        answered = await answerCase({ ...context, rep, testCase });
      } catch (error) {
        await onFailure({ attempt: { prompt_id: testCase.id, rep }, ...failureOf(error) });
        continue;
      }
      const { saved, trace } = answered;
      await writeFile(
        new URL(`traces/${attemptKey(saved)}.json`, variantDir),
        JSON.stringify(trace, null, 2),
      );
      await appendLine({ path: new URL("answers.jsonl", variantDir), row: saved });
      print(
        `answered ${testCase.id} rep${rep}${saved.failures.length ? `, failed checks: ${saved.failures.join("; ")}` : ""}`,
      );
    }
  };
  await Promise.all(Array.from({ length: context.options.concurrency }, worker));
}

/**
 * Score every saved answer that has no row in results.jsonl yet, whichever
 * run it came from. An answer with nothing to judge scores 0 without a call.
 */
async function judgeSaved({
  anthropic,
  options,
  cases,
  variantDir,
  onFailure,
  print,
  sleep,
}: JudgeSavedProps): Promise<void> {
  const path = new URL("results.jsonl", variantDir);
  const answers = await readLines({
    path: new URL("answers.jsonl", variantDir),
    schema: savedAnswer,
  });
  const scored = new Set((await readLines({ path, schema: resultRow })).map(attemptKey));
  const tier = options.judgeNow ? "standard" : "batch";
  const save = async (row: ResultRow): Promise<void> => {
    await appendLine({ path, row });
    print(
      `${row.grade.pass ? "pass" : "FAIL"} ${row.prompt_id} rep${row.rep}: ${row.explanation.pass}`,
    );
  };
  const items: SavedItem[] = [];
  for (const saved of answers.filter((answer) => !scored.has(attemptKey(answer)))) {
    const testCase = cases.find(({ id }) => id === saved.prompt_id);
    if (!testCase) {
      print(`no question called ${saved.prompt_id} any more: its answer is not judged`);
    } else if (saved.answer.trim()) {
      const { calls, answer } = saved;
      items.push({ key: attemptKey(saved), testCase, calls, answer, saved });
    } else {
      const verdict = noAnswer("no answer to judge");
      await save(scoredRow({ saved, verdict, effort: options.judgeEffort, tier }));
    }
  }
  if (items.length === 0) {
    return;
  }
  print(
    `${items.length} answers need a verdict${options.judgeNow ? ", right away at full price" : ", through the Batch API at half price. Most batches end within an hour, the longest take a day. You can stop this run: --judge-only reads the verdicts later"}`,
  );
  await judgeAll({
    anthropic,
    options,
    items,
    log: new URL("judge-batches.jsonl", variantDir),
    print,
    sleep,
    onVerdict: async ({ item, verdict, effort }) => {
      await save(scoredRow({ saved: item.saved, verdict, effort, tier }));
    },
    onFailure: async ({ item, failureClass, message }) => {
      await onFailure({ attempt: item.saved, failureClass, message });
    },
  });
}

/**
 * One run of a variant, in two steps that each pick up where the last run
 * stopped. First it asks every question that has no saved answer (none with
 * --judge-only, and then it needs no MCP server). Then the judge scores every
 * saved answer that has no score. It writes answers.jsonl, traces/,
 * results.jsonl and errors.jsonl.
 */
export async function runEvals({
  options,
  cases,
  anthropic,
  connect: open,
  flowDir,
  print,
  sleep,
}: RunEvalsProps): Promise<void> {
  const variantDir = new URL(`${options.variant}/`, flowDir);
  const answersPath = new URL("answers.jsonl", variantDir);
  const resultsPath = new URL("results.jsonl", variantDir);
  const answered = new Set(
    [
      ...(await readLines({ path: answersPath, schema: savedAnswer })),
      ...(await readLines({ path: resultsPath, schema: resultRow })),
    ].map(attemptKey),
  );
  const asked = cases.filter(({ id }) => options.only.length === 0 || options.only.includes(id));
  const queue = options.judgeOnly
    ? []
    : asked.flatMap((testCase) =>
        Array.from({ length: options.reps }, (_unused, rep) => ({ testCase, rep })).filter(
          ({ rep }) => !answered.has(attemptKey({ prompt_id: testCase.id, rep })),
        ),
      );
  print(
    `${asked.length} cases × ${options.reps} reps (${queue.length} to ask), ${options.model} at effort ${options.effort}${options.skill ? ", with the skill" : ""}, judged by ${options.judgeModel} → ${variantDir.pathname}`,
  );
  const connection = queue.length > 0 ? await open() : undefined;
  if (connection) {
    print(`${connection.tools.length} tools from ${options.url}`);
  }
  if (options.dryRun) {
    await connection?.mcp.close();
    return;
  }
  await mkdir(new URL("traces/", variantDir), { recursive: true });
  let errors = 0;
  const onFailure: AskAllProps["onFailure"] = async ({ attempt, failureClass, message }) => {
    errors++;
    const { prompt_id: promptId, rep } = attempt;
    await appendLine({
      path: new URL("errors.jsonl", variantDir),
      row: { prompt_id: promptId, rep, failure_class: failureClass, error: message },
    });
    print(`ERROR ${promptId} rep${rep} (${failureClass}): ${message}`);
  };
  if (connection) {
    await askAll({ anthropic, ...connection, options, queue, variantDir, onFailure, print });
    await connection.mcp.close();
  }
  await judgeSaved({ anthropic, options, cases, variantDir, onFailure, print, sleep });
  const rows = await readLines({ path: resultsPath, schema: resultRow });
  const scored = new Set(rows.map(attemptKey));
  const answers = await readLines({ path: answersPath, schema: savedAnswer });
  const waiting = new Set(answers.map(attemptKey).filter((key) => !scored.has(key))).size;
  for (const line of summary({ rows, waiting, errors })) {
    print(line);
  }
  print(
    "Report: node <claude-api skill>/shared/evals/report/build-report-lite.mjs .claude/hillclimb/transit-tools/",
  );
}

/** The eval run, by hand only: it calls a model and costs API usage, so never in CI. */
async function main(): Promise<void> {
  const options = readOptions();
  const shared = {
    options,
    anthropic: new Anthropic({ maxRetries: 0 }),
    flowDir: FLOW_DIR,
    print: printLine,
    sleep: Bun.sleep,
  };
  if (options.calibrateJudge) {
    const cases = EVAL_CASES.filter(
      ({ id }) => options.only.length === 0 || options.only.includes(id),
    );
    await calibrateJudge({ ...shared, cases });
    return;
  }
  await runEvals({ ...shared, cases: EVAL_CASES, connect: () => connect(options) });
}

if (import.meta.main) {
  await main();
}
