import { parseArgs } from "node:util";
import Anthropic from "@anthropic-ai/sdk";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { EVAL_CASES } from "./evals/cases.ts";
import { gradeRun } from "./evals/grade.ts";
import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import type { EvalCall, EvalGrade } from "./evals/grade.types.ts";
import type { EvalOptions, RunCaseProps, SystemPromptProps, ToolOutput } from "./evals.types.ts";

const SKILL_FILE = new URL("../../../skills/israel-transit/SKILL.md", import.meta.url);
const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;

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
      json: { type: "boolean", default: false },
      "dry-run": { type: "boolean", default: false },
    },
  });
  const effort = EFFORTS.find((level) => level === values.effort);
  if (!effort) {
    throw new Error(`--effort must be one of ${EFFORTS.join(", ")}`);
  }
  return {
    url: values.url,
    model: values.model,
    effort,
    skill: values.skill,
    only: values.only.split(",").filter(Boolean),
    maxTurns: Number(values["max-turns"]),
    json: values.json,
    dryRun: values["dry-run"],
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

/** True for a plain JSON object. */
function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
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
 * Run one question: the model calls the server's tools until it answers,
 * then the run is graded. A refusal, a cut-off answer or too many turns fail it.
 */
async function runCase({
  anthropic,
  mcp,
  tools,
  system,
  options,
  testCase,
}: RunCaseProps): Promise<EvalGrade & { calls: EvalCall[]; answer: string }> {
  const messages: Anthropic.Beta.Messages.BetaMessageParam[] = [
    { role: "user", content: testCase.question },
  ];
  const calls: EvalCall[] = [];
  for (let turn = 0; turn < options.maxTurns; turn++) {
    const response = await anthropic.beta.messages.create({
      model: options.model,
      max_tokens: 16000,
      system,
      tools,
      messages,
      output_config: { effort: options.effort },
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
    });
    messages.push({ role: "assistant", content: response.content });
    if (response.stop_reason === "end_turn") {
      const answer = response.content
        .map((block) => (block.type === "text" ? block.text : ""))
        .join("");
      return { ...gradeRun({ testCase, calls, answer }), calls, answer };
    }
    if (response.stop_reason !== "tool_use") {
      const failure = `stopped with ${String(response.stop_reason)}`;
      return { id: testCase.id, pass: false, failures: [failure], calls, answer: "" };
    }
    const results: Anthropic.Beta.Messages.BetaToolResultBlockParam[] = [];
    for (const block of response.content) {
      if (block.type !== "tool_use") {
        continue;
      }
      const args = isObject(block.input) ? block.input : {};
      const { text, isError } = toolOutput(
        await mcp.callTool({ name: block.name, arguments: args }),
      );
      calls.push({ name: block.name, args, result: parsedResult(text) });
      results.push({
        type: "tool_result",
        tool_use_id: block.id,
        content: text,
        is_error: isError,
      });
    }
    messages.push({ role: "user", content: results });
  }
  return {
    id: testCase.id,
    pass: false,
    failures: [`no answer after ${options.maxTurns} turns`],
    calls,
    answer: "",
  };
}

/**
 * The eval run, by hand only (it calls a model and costs API usage; never in
 * CI): connect to the MCP server, ask every question, print a line per case
 * and the score.
 */
async function main(): Promise<void> {
  const options = readOptions();
  const cases = EVAL_CASES.filter(
    (testCase) => options.only.length === 0 || options.only.includes(testCase.id),
  );
  const mcp = new Client({ name: "israel-transit-evals", version: "1.0.0" });
  await mcp.connect(new StreamableHTTPClientTransport(new URL(options.url)));
  const listed = await mcp.listTools();
  const tools = listed.tools.filter(forModels).map(toApiTool);
  const skill = options.skill ? await Bun.file(SKILL_FILE).text() : undefined;
  const system = systemPrompt({ instructions: mcp.getInstructions(), skill });
  print(
    `${cases.length} cases, ${tools.length} tools from ${options.url}, model ${options.model} (effort ${options.effort})${options.skill ? ", with the skill" : ""}`,
  );
  if (options.dryRun) {
    await mcp.close();
    return;
  }
  const anthropic = new Anthropic();
  const grades = [];
  for (const testCase of cases) {
    const grade = await runCase({ anthropic, mcp, tools, system, options, testCase });
    grades.push(grade);
    const detail = grade.pass ? "" : ` (${grade.failures.join("; ")})`;
    print(
      `${grade.pass ? "pass" : "FAIL"} ${grade.id}: ${grade.calls.map((call) => call.name).join(" → ") || "no tools"}${detail}`,
    );
  }
  await mcp.close();
  const passed = grades.filter((grade) => grade.pass).length;
  print(`score: ${passed}/${grades.length}`);
  if (options.json) {
    print(JSON.stringify(grades, null, 2));
  }
}

await main();
