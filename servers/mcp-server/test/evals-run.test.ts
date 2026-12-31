import { expect, test } from "bun:test";
import { runCase } from "../scripts/evals.ts";
import { usageLine } from "../scripts/evals/usage.ts";
import { FakeMessagesApi } from "./fake-messages-api.ts";
import type { EvalOptions } from "../scripts/evals.types.ts";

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
  calibrateJudge: false,
};
const CACHE = { type: "ephemeral" };

/** One attempt with two tool calls, against the fake API. */
async function attemptWithTwoCalls() {
  const api = new FakeMessagesApi([
    { tool: "search_stops", usage: { input_tokens: 5, cache_creation_input_tokens: 9000 } },
    {
      tool: "get_stop_arrivals",
      usage: { input_tokens: 5, cache_read_input_tokens: 9000, cache_creation_input_tokens: 400 },
    },
    { text: "In 4 minutes.", usage: { cache_read_input_tokens: 9400, output_tokens: 12 } },
  ]);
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
