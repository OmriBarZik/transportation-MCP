import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { type } from "arktype";
import { calibrateJudge, runCase, runEvals } from "../scripts/evals.ts";
import { EVAL_CASES } from "../scripts/evals/cases.ts";
import { judgeRequest } from "../scripts/evals/judge.ts";
import { attemptKey, readLines, resultRow } from "../scripts/evals/rows.ts";
import { usageLine } from "../scripts/evals/usage.ts";
import {
  erroredResult,
  FakeMessagesApi,
  stoppedResult,
  verdictResult,
} from "./fake-messages-api.ts";
import type { EvalOptions } from "../scripts/evals.types.ts";
import type { EvalCase } from "../scripts/evals/cases.types.ts";
import type { ResultRow } from "../scripts/evals/rows.types.ts";
import type { NoVerdictCase, RunOutcome, RunProps } from "./evals-run.test.types.ts";

const OPTIONS: EvalOptions = {
  url: "",
  model: "claude-opus-5-6",
  effort: "medium",
  skill: false,
  only: [],
  maxTurns: 12,
  variant: "baseline",
  reps: 1,
  concurrency: 1,
  timeoutSeconds: 10,
  dryRun: false,
  judgeModel: "claude-sonnet-5-6",
  judgeEffort: "medium",
  judgeNow: false,
  judgeOnly: false,
  calibrateJudge: false,
};
const CACHE = { type: "ephemeral" };

/** One attempt with two tool calls, against the fake API. */
async function attemptWithTwoCalls() {
  const api = new FakeMessagesApi({
    replies: [
      { tool: "search_stops", usage: { input_tokens: 5, cache_creation_input_tokens: 9000 } },
      {
        tool: "get_stop_arrivals",
        usage: { input_tokens: 5, cache_read_input_tokens: 9000, cache_creation_input_tokens: 400 },
      },
      { text: "In 4 minutes.", usage: { cache_read_input_tokens: 9400, output_tokens: 12 } },
    ],
  });
  const run = await runCase({
    anthropic: api.client,
    mcp: { callTool: () => Promise.resolve({ content: [{ type: "text", text: "{}" }] }) },
    tools: [{ name: "search_stops", input_schema: { type: "object" } }],
    system: "Now in Israel: 10:00.",
    options: OPTIONS,
    testCase: {
      id: "case",
      language: "en",
      source: "synthetic",
      question: "When is the 347?",
      expect: {},
    },
    signal: new AbortController().signal,
  });
  await api.stop();
  return { run, requests: api.requests };
}

test("runCase marks the shared instructions and the conversation for the prompt cache on every call", async () => {
  const { requests } = await attemptWithTwoCalls();
  expect(requests.map((request) => [request.cache_control, request.system])).toEqual(
    requests.map(() => [
      CACHE,
      [{ type: "text", text: "Now in Israel: 10:00.", cache_control: CACHE }],
    ]),
  );
});

test("runCase only adds to what it sent before, so each call can read the last one from the cache", async () => {
  const { requests } = await attemptWithTwoCalls();
  const [first, second, third] = requests.map(({ messages, ...rest }) => ({ messages, rest }));
  expect([requests.length, second.rest, third.rest]).toEqual([3, first.rest, first.rest]);
  expect([
    second.messages.slice(0, first.messages.length),
    third.messages.slice(0, second.messages.length),
  ]).toEqual([first.messages, second.messages]);
});

test("runCase adds up what every call read from the cache and wrote to it", async () => {
  const { run } = await attemptWithTwoCalls();
  expect(run.usage).toEqual({
    input_tokens: 10,
    output_tokens: 12,
    cache_read_input_tokens: 18_400,
    cache_creation_input_tokens: 9400,
  });
});

test("usageLine says how much of the input came from the cache", () => {
  const usage = {
    input_tokens: 100,
    output_tokens: 50,
    cache_read_input_tokens: 900,
    cache_creation_input_tokens: 250,
  };
  expect(usageLine({ label: "answers", usages: [usage, usage] })).toBe(
    "answers: 2,500 tokens in (72% read from the cache, 20% written to it, 8% not cached), 100 out",
  );
});

test("usageLine of a run with no calls divides by nothing", () => {
  expect(usageLine({ label: "judge", usages: [] })).toBe(
    "judge: 0 tokens in (0% read from the cache, 0% written to it, 0% not cached), 0 out",
  );
});

const CASES: EvalCase[] = [
  {
    id: "first-en",
    language: "en",
    source: "synthetic",
    question: "When is the 347?",
    expect: { rubric: ["It names line 347."] },
  },
  {
    id: "second-en",
    language: "en",
    source: "synthetic",
    question: "When is line 5?",
    expect: {},
  },
];
const ANSWERS = [{ text: "The 347 comes in 4 minutes." }, { text: "Line 5 comes in 9 minutes." }];

/** A new directory for a run's files. */
function newFlowDir(): URL {
  return pathToFileURL(`${mkdtempSync(join(tmpdir(), "evals-"))}/`);
}

/** Run the evals on two questions against the fake API, with no MCP server. */
async function startRun({
  api,
  flowDir,
  options,
  stopAtWait = false,
  stopAtLine,
}: RunProps): Promise<RunOutcome> {
  const outcome: RunOutcome = { lines: [], connections: 0, stopped: "" };
  try {
    await runEvals({
      options: { ...OPTIONS, ...options },
      cases: CASES,
      anthropic: api.client,
      flowDir,
      connect: () => {
        outcome.connections++;
        return Promise.resolve({
          mcp: {
            callTool: () => Promise.resolve({ content: [{ type: "text", text: "{}" }] }),
            close: () => Promise.resolve(),
          },
          tools: [],
          system: "Now in Israel: 10:00.",
        });
      },
      print: (line) => {
        outcome.lines.push(line);
        if (stopAtLine && line.includes(stopAtLine)) {
          throw new Error("stopped");
        }
      },
      sleep: () => (stopAtWait ? Promise.reject(new Error("stopped")) : Promise.resolve()),
    });
  } catch (error) {
    outcome.stopped = error instanceof Error ? error.message : String(error);
  }
  return outcome;
}

/** The scored rows on disk. */
async function rowsOf(flowDir: URL): Promise<ResultRow[]> {
  return await readLines({
    path: new URL("baseline/results.jsonl", flowDir),
    schema: resultRow,
  });
}

/** Whether each scored question passed, by its name. */
async function scoresOf(flowDir: URL): Promise<Record<string, number>> {
  const rows = await rowsOf(flowDir);
  return Object.fromEntries(rows.map((row) => [row.prompt_id, row.grade.pass]));
}

/** Why each failed attempt on disk failed. */
async function failuresOf(flowDir: URL): Promise<string[]> {
  const rows = await readLines({
    path: new URL("baseline/errors.jsonl", flowDir),
    schema: type({ failure_class: "string" }),
  });
  return rows.map((row) => row.failure_class);
}

test("a run asks the questions one by one and sends all its answers to the judge as one batch", async () => {
  const api = new FakeMessagesApi({
    replies: ANSWERS,
    judge: ({ key }) => verdictResult({ holds: key === "first-en_rep0" }),
  });
  const flowDir = newFlowDir();
  const { stopped } = await startRun({ api, flowDir });
  await api.stop();
  expect([stopped, api.requests.length, api.batches.map((batch) => batch.length)]).toEqual([
    "",
    2,
    [2],
  ]);
  expect(await scoresOf(flowDir)).toEqual({ "first-en": 1, "second-en": 0 });
});

test("the judge reads the same request in a batch as it does right away", async () => {
  const api = new FakeMessagesApi({ replies: ANSWERS });
  await startRun({ api, flowDir: newFlowDir(), options: { only: ["first-en"] } });
  await api.stop();
  expect(api.batches[0][0].params).toMatchObject(
    judgeRequest({
      model: OPTIONS.judgeModel,
      effort: OPTIONS.judgeEffort,
      testCase: CASES[0],
      calls: [],
      answer: ANSWERS[0].text,
    }),
  );
});

test("a run stopped while it waits loses nothing: --judge-only scores the same answers from the same batch", async () => {
  const api = new FakeMessagesApi({ replies: ANSWERS, states: [["in_progress", "ended"]] });
  const flowDir = newFlowDir();
  const first = await startRun({ api, flowDir, stopAtWait: true });
  const before = await scoresOf(flowDir);
  const second = await startRun({ api, flowDir, options: { judgeOnly: true } });
  await api.stop();
  expect([first.stopped, before]).toEqual(["stopped", {}]);
  expect([second.stopped, second.connections, await scoresOf(flowDir)]).toEqual([
    "",
    0,
    { "first-en": 1, "second-en": 1 },
  ]);
  expect([api.requests.length, api.batches.length]).toEqual([2, 1]);
});

test("a run stopped halfway through a batch's results scores each answer once", async () => {
  const api = new FakeMessagesApi({ replies: ANSWERS });
  const flowDir = newFlowDir();
  await startRun({ api, flowDir, stopAtLine: "pass second-en" });
  const { lines } = await startRun({ api, flowDir });
  await api.stop();
  const rows = await rowsOf(flowDir);
  expect(rows.map((row) => row.prompt_id)).toEqual(["second-en", "first-en"]);
  expect([api.requests.length, api.batches.length]).toEqual([2, 1]);
  // The last summary counts every row of the variant, also those of the stopped run.
  expect(lines.filter((line) => line.startsWith("pass:"))).toEqual([
    "pass: 100% ± 0 (95%, 2 scored attempts, 0 truncated, 0 errors)",
  ]);
});

test("a finished run started again asks and judges nothing", async () => {
  const api = new FakeMessagesApi({ replies: ANSWERS });
  const flowDir = newFlowDir();
  await startRun({ api, flowDir });
  const { connections } = await startRun({ api, flowDir });
  await api.stop();
  expect([connections, api.requests.length, api.batches.length]).toEqual([0, 2, 1]);
});

test("a question that failed is asked again by the next run, and the saved answer is not", async () => {
  // The first question gets a response the fake API has none for: an error 400.
  const api = new FakeMessagesApi({ replies: [ANSWERS[0]] });
  const flowDir = newFlowDir();
  await startRun({ api, flowDir });
  await api.stop();
  const later = new FakeMessagesApi({ replies: [ANSWERS[1]] });
  await startRun({ api: later, flowDir });
  await later.stop();
  expect([api.requests.length, later.requests.length, later.batches.length]).toEqual([1, 1, 1]);
  expect(await scoresOf(flowDir)).toEqual({ "first-en": 1, "second-en": 1 });
});

test("a broken verdict goes back to the judge once, without the answers that got theirs", async () => {
  const api = new FakeMessagesApi({
    replies: ANSWERS,
    judge: ({ key, batch }) =>
      key === "first-en_rep0" && batch === 1
        ? stoppedResult("schema_enforcement_failed")
        : verdictResult({ holds: true }),
  });
  const flowDir = newFlowDir();
  await startRun({ api, flowDir });
  await api.stop();
  expect(api.batches.map((batch) => batch.map((request) => request.custom_id))).toEqual([
    ["first-en_rep0", "second-en_rep0"],
    ["first-en_rep0"],
  ]);
  const rows = await rowsOf(flowDir);
  expect(rows.map((row) => [row.prompt_id, row.meta.judge_retries])).toEqual([
    ["second-en", 0],
    ["first-en", 1],
  ]);
});

test("a run stopped right after it sent a second try reads both batches and sends nothing again", async () => {
  const api = new FakeMessagesApi({
    replies: ANSWERS,
    judge: ({ key, batch }) =>
      key === "first-en_rep0" && batch === 1
        ? stoppedResult("schema_enforcement_failed")
        : verdictResult({ holds: true }),
  });
  const flowDir = newFlowDir();
  await startRun({ api, flowDir });
  // Put the files back to that moment: both batches sent, neither written down as read, no scores.
  const log = Bun.file(new URL("baseline/judge-batches.jsonl", flowDir));
  const sent = (await log.text()).split("\n").filter((line) => line.includes('"sent"'));
  await log.write(`${sent.join("\n")}\n`);
  await Bun.file(new URL("baseline/results.jsonl", flowDir)).delete();
  await startRun({ api, flowDir, options: { judgeOnly: true } });
  await api.stop();
  expect([sent.length, api.batches.length]).toEqual([2, 2]);
  expect(await scoresOf(flowDir)).toEqual({ "first-en": 1, "second-en": 1 });
});

test("a batch of another workspace stops the run with what to do about it", async () => {
  const api = new FakeMessagesApi({ replies: ANSWERS, states: [["unknown"]] });
  const { stopped } = await startRun({ api, flowDir: newFlowDir() });
  await api.stop();
  expect(stopped).toStartWith("msgbatch_1 is not in this API workspace.");
});

test("a dry run connects to the server and calls no model", async () => {
  const api = new FakeMessagesApi({});
  const { lines, connections } = await startRun({
    api,
    flowDir: newFlowDir(),
    options: { dryRun: true },
  });
  await api.stop();
  expect([connections, api.requests.length, lines.length]).toEqual([1, 0, 2]);
});

test.each<NoVerdictCase>([
  {
    name: "keeps breaking its schema",
    result: stoppedResult("schema_enforcement_failed"),
    failureClass: "judge_error",
    batches: 2,
  },
  {
    name: "refuses",
    result: stoppedResult("refusal"),
    failureClass: "judge_error",
    batches: 1,
  },
  {
    name: "is another model",
    result: verdictResult({ holds: true, model: "claude-haiku-5-5" }),
    failureClass: "judge_error",
    batches: 1,
  },
  {
    name: "gets a request the API refuses",
    result: erroredResult("invalid_request_error"),
    failureClass: "api_error",
    batches: 1,
  },
  {
    name: "keeps meeting a failing server",
    result: erroredResult("api_error"),
    failureClass: "api_error",
    batches: 2,
  },
  {
    name: "runs out of time",
    result: { type: "expired" },
    failureClass: "api_error",
    batches: 1,
  },
  { name: "is canceled", result: { type: "canceled" }, failureClass: "api_error", batches: 1 },
])(
  "an answer whose judge $name is an error and no score, and the next run judges it again",
  async ({ result, failureClass, batches }) => {
    const api = new FakeMessagesApi({ replies: ANSWERS, judge: () => result });
    const flowDir = newFlowDir();
    const { lines } = await startRun({ api, flowDir, options: { only: ["first-en"] } });
    await api.stop();
    expect(await failuresOf(flowDir)).toEqual([failureClass]);
    expect([api.batches.length, await scoresOf(flowDir)]).toEqual([batches, {}]);
    expect(lines).toContain("1 more answers have no verdict yet: run again with --judge-only");
    const later = new FakeMessagesApi({});
    await startRun({ api: later, flowDir, options: { judgeOnly: true } });
    await later.stop();
    expect([later.requests.length, await scoresOf(flowDir)]).toEqual([0, { "first-en": 1 }]);
  },
);

test("a refusal scores 0 without asking the judge", async () => {
  const api = new FakeMessagesApi({ replies: [{ text: "I can't.", stop: "refusal" }] });
  const flowDir = newFlowDir();
  await startRun({ api, flowDir, options: { only: ["first-en"] } });
  await api.stop();
  expect([api.batches.length, await scoresOf(flowDir)]).toEqual([0, { "first-en": 0 }]);
});

test("a batch whose results the API no longer keeps is judged again", async () => {
  const api = new FakeMessagesApi({ replies: ANSWERS, states: [["in_progress", "archived"]] });
  const flowDir = newFlowDir();
  await startRun({ api, flowDir, stopAtWait: true });
  await startRun({ api, flowDir, options: { judgeOnly: true } });
  await api.stop();
  expect([api.requests.length, api.batches.map((batch) => batch.length)]).toEqual([2, [2, 2]]);
  expect(await scoresOf(flowDir)).toEqual({ "first-en": 1, "second-en": 1 });
});

test("a run that waits lives through a failing server", async () => {
  const api = new FakeMessagesApi({
    replies: ANSWERS,
    states: [["in_progress", "down", "down", "ended"]],
  });
  const flowDir = newFlowDir();
  const { stopped, lines } = await startRun({ api, flowDir });
  await api.stop();
  expect([stopped, await scoresOf(flowDir)]).toEqual(["", { "first-en": 1, "second-en": 1 }]);
  expect(lines.filter((line) => line.startsWith("waiting"))).toEqual([
    "waiting for the judge: 2 answers in msgbatch_1, sent 2026-12-31T10:00:00Z",
  ]);
});

test("--judge-now judges each answer in a call of its own, at the full price it says", async () => {
  const verdict = JSON.stringify({
    answers: { holds: true, why: "fine" },
    faithful: { holds: true, why: "fine" },
    honest: { holds: true, why: "fine" },
    case: { holds: true, why: "fine" },
  });
  const api = new FakeMessagesApi({ replies: [ANSWERS[0], { text: verdict }] });
  const flowDir = newFlowDir();
  await startRun({ api, flowDir, options: { judgeNow: true, only: ["first-en"] } });
  await api.stop();
  const rows = await rowsOf(flowDir);
  expect(api.requests.map((request) => request.model)).toEqual([OPTIONS.model, OPTIONS.judgeModel]);
  expect([api.batches.length, rows.map((row) => row.meta.judge_tier)]).toEqual([0, ["standard"]]);
});

test("--judge-now leaves alone the answers a batch already holds", async () => {
  const api = new FakeMessagesApi({ replies: ANSWERS, states: [["in_progress"]] });
  const flowDir = newFlowDir();
  await startRun({ api, flowDir, stopAtWait: true });
  await startRun({ api, flowDir, options: { judgeNow: true } });
  await api.stop();
  expect([api.requests.length, api.batches.length, await scoresOf(flowDir)]).toEqual([2, 1, {}]);
});

test("--calibrate-judge sends every wrong answer in one batch and counts what it let through", async () => {
  const api = new FakeMessagesApi({
    judge: ({ key }) => verdictResult({ holds: key === "first-en_dont_know" }),
  });
  const lines: string[] = [];
  await calibrateJudge({
    options: OPTIONS,
    cases: CASES,
    anthropic: api.client,
    flowDir: newFlowDir(),
    print: (line) => lines.push(line),
    sleep: () => Promise.resolve(),
  });
  await api.stop();
  expect(api.batches.map((batch) => batch.length)).toEqual([4]);
  expect(lines.at(-1)).toBe("The judge let 1 wrong answers through (should be 0), 0 errors.");
});

test("every question's name fits the ids a batch takes", () => {
  const keys = EVAL_CASES.flatMap(({ id }) => [
    attemptKey({ prompt_id: id, rep: 99 }),
    `${id}_wrong_question`,
  ]);
  expect(keys.filter((key) => !/^[a-zA-Z0-9_-]{1,64}$/.test(key))).toEqual([]);
});
