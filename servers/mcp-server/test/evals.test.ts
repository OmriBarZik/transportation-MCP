import { expect, test } from "bun:test";
import { EVAL_CASES } from "../scripts/evals/cases.ts";
import { gradeRun, inventedTimes } from "../scripts/evals/grade.ts";
import { TOOLS } from "../src/tools/index.ts";
import type { EvalCall } from "../scripts/evals/grade.types.ts";
import type { GradeCase, InventedCase, ScoreCase } from "./evals.test.types.ts";

const ARRIVALS: EvalCall = {
  name: "get_stop_arrivals",
  args: { stop_code: "21472", line: "347" },
  result: { lines: [{ arrivals: [{ trust: "live" }] }] },
};
const BOARD: EvalCall = { name: "show_stop_view", args: { stop_code: "21472" } };
const ESTIMATED: EvalCall = {
  ...ARRIVALS,
  result: { lines: [{ arrivals: [{ trust: "estimated" }, { trust: "planned" }] }] },
};

test.each<GradeCase>([
  {
    name: "a good live answer passes",
    expect: { tools: ["get_stop_arrivals"], boardLast: true, answer: [/347/] },
    calls: [ARRIVALS, BOARD],
    answer: "The 347 comes in 4 minutes.",
    failures: [],
  },
  {
    name: "a missing tool fails",
    expect: { tools: ["search_stops"] },
    calls: [ARRIVALS],
    answer: "ok",
    failures: ["did not call search_stops"],
  },
  {
    name: "either of two tools is enough",
    expect: { anyOf: [["get_stop_arrivals", "get_stop_schedule"]] },
    calls: [ARRIVALS],
    answer: "ok",
    failures: [],
  },
  {
    name: "a forbidden tool fails",
    expect: { notTools: ["show_stop_view"] },
    calls: [ARRIVALS, BOARD],
    answer: "ok",
    failures: ["called show_stop_view"],
  },
  {
    name: "the view's own refresh tool always fails",
    expect: {},
    calls: [{ name: "refresh_stop_board", args: {} }],
    answer: "ok",
    failures: ["called refresh_stop_board"],
  },
  {
    name: "arguments must match, in either named tool",
    expect: {
      args: [
        { tool: "get_stop_schedule|get_stop_arrivals", match: { line: "347", stop_code: /^214/ } },
      ],
    },
    calls: [ARRIVALS],
    answer: "ok",
    failures: [],
  },
  {
    name: "a wrong argument fails",
    expect: { args: [{ tool: "get_stop_arrivals", match: { to_stop: "28627" } }] },
    calls: [ARRIVALS],
    answer: "ok",
    failures: ['no get_stop_arrivals call with {"to_stop":"28627"}'],
  },
  {
    name: "the board must come last",
    expect: { boardLast: true },
    calls: [BOARD, ARRIVALS],
    answer: "ok",
    failures: ["did not end with show_stop_view once"],
  },
  {
    name: "the board twice fails",
    expect: {},
    calls: [ARRIVALS, BOARD, BOARD],
    answer: "ok",
    failures: ["called show_stop_view 2 times"],
  },
  {
    name: "too many calls fail",
    expect: { maxCalls: 1 },
    calls: [ARRIVALS, BOARD],
    answer: "ok",
    failures: ["made 2 tool calls (most allowed: 1)"],
  },
  {
    name: "an answer in the wrong language fails",
    expect: { answer: [/[\u0590-\u05FF]/] },
    calls: [],
    answer: "In 4 minutes.",
    failures: ["answer does not match /[\\u0590-\\u05FF]/"],
  },
  {
    name: "estimated times the answer passes off as live fail",
    expect: {},
    calls: [ESTIMATED],
    answer: "The 347 comes in 4 minutes.",
    failures: ["answer does not say its times are estimated or planned"],
  },
  {
    name: "estimated times the answer names pass",
    expect: {},
    calls: [ESTIMATED],
    answer: "הקו מגיע בעוד כ־4 דקות (זמן משוער).",
    failures: [],
  },
])("gradeRun: $name", ({ expect: expected, calls, answer, failures }) => {
  const testCase = {
    id: "case",
    language: "en" as const,
    source: "synthetic" as const,
    question: "?",
    expect: expected,
  };
  const grade = gradeRun({ testCase, calls, answer });
  expect([grade.pass, grade.failures]).toEqual([failures.length === 0, failures]);
});

test.each<ScoreCase>([
  { name: "a missing tool", calls: [], answer: "ok", zero: ["pass", "tools"] },
  {
    name: "the board twice",
    calls: [ARRIVALS, BOARD, BOARD],
    answer: "ok",
    zero: ["pass", "board"],
  },
  {
    name: "estimated times passed off as live",
    calls: [ESTIMATED],
    answer: "In 4 minutes.",
    zero: ["pass", "trust"],
  },
  {
    name: "a time no tool returned, which counts only as a diagnostic",
    calls: [ARRIVALS],
    answer: "It comes at 08:14.",
    zero: ["grounded"],
  },
])("gradeRun scores each check on its own: $name", ({ calls, answer, zero }) => {
  const testCase = {
    id: "case",
    language: "en" as const,
    source: "synthetic" as const,
    question: "?",
    expect: { tools: ["get_stop_arrivals"] },
  };
  const { scores } = gradeRun({ testCase, calls, answer });
  expect(
    Object.entries(scores)
      .filter(([, score]) => score === 0)
      .map(([key]) => key),
  ).toEqual(zero);
});

test.each<InventedCase>([
  { name: "times from a tool result", answer: "At 8:05 and 08:20.", invented: [] },
  { name: "a time from the question", answer: "From 07:30 on.", invented: [] },
  { name: "a time from nowhere", answer: "At 08:05, then 09:41.", invented: ["09:41"] },
  { name: "no times at all", answer: "In about 4 minutes.", invented: [] },
])("inventedTimes finds $name", ({ answer, invented }) => {
  const calls = [
    { name: "get_stop_schedule", args: {}, text: '{"time":"08:05"},{"time":"08:20"}' },
  ];
  expect(inventedTimes({ calls, answer, question: "Anything after 7:30?" })).toEqual(invented);
});

const TOOL_NAMES = new Set(TOOLS.filter((tool) => !tool.appOnly).map((tool) => tool.listing.name));

/** Every tool name a case refers to. */
function toolsOf(index: number): string[] {
  const { expect: expected } = EVAL_CASES[index];
  return [
    ...(expected.tools ?? []),
    ...(expected.anyOf ?? []).flat(),
    ...(expected.notTools ?? []),
    ...(expected.args ?? []).flatMap((arg) => arg.tool.split("|")),
  ];
}

test.each(EVAL_CASES.map((testCase, index) => [testCase.id, index] as const))(
  "eval case %s names only tools a model can call",
  (_id, index) => {
    expect(toolsOf(index).filter((name) => !TOOL_NAMES.has(name))).toEqual([]);
  },
);

test("eval cases have unique ids, say their language, and the synthetic ones come in pairs", () => {
  const ids = EVAL_CASES.map((testCase) => testCase.id);
  const hebrew = EVAL_CASES.filter((testCase) => /[\u0590-\u05FF]/.test(testCase.question));
  const synthetic = EVAL_CASES.filter((testCase) => testCase.source === "synthetic");
  expect(new Set(ids).size).toBe(ids.length);
  expect(hebrew.map((testCase) => testCase.language)).toEqual(hebrew.map(() => "he"));
  expect(synthetic.filter((testCase) => testCase.language === "he").length * 2).toBe(
    synthetic.length,
  );
});

/** Argument values an oracle run picks from, for cases that match an argument by pattern. */
const SAMPLES = ["08:00", "09:00", "2026-12-27", "28627"];

/**
 * A run that does exactly what a case asks: its tools, its first choice of
 * each group, a call with its arguments, the board last when wanted, and an
 * answer in its language. Every case must be passable this way.
 */
function oracleRun(index: number): { calls: EvalCall[]; answer: string } {
  const { expect: expected, language } = EVAL_CASES[index];
  const calls: EvalCall[] = [
    ...(expected.tools ?? []).filter((name) => name !== "show_stop_view"),
    ...(expected.anyOf ?? []).map((group) => group[0]),
  ].map((name) => ({ name, args: {} }));
  for (const { tool, match } of expected.args ?? []) {
    const args = Object.fromEntries(
      Object.entries(match).map(([key, value]) => [
        key,
        value instanceof RegExp ? SAMPLES.find((sample) => value.test(sample)) : value,
      ]),
    );
    calls.push({ name: tool.split("|")[0], args });
  }
  if (expected.boardLast || expected.tools?.includes("show_stop_view")) {
    calls.push({ name: "show_stop_view", args: {} });
  }
  return { calls, answer: language === "he" ? "התשובה בעברית" : "The answer in English" };
}

test.each(EVAL_CASES.map((testCase, index) => [testCase.id, index] as const))(
  "eval case %s passes a run that does what it asks (oracle)",
  (_id, index) => {
    const { calls, answer } = oracleRun(index);
    expect(gradeRun({ testCase: EVAL_CASES[index], calls, answer }).failures).toEqual([]);
  },
);

test.each(EVAL_CASES.map((testCase, index) => [testCase.id, index] as const))(
  "eval case %s fails a run with no tools and no answer (null)",
  (_id, index) => {
    expect(gradeRun({ testCase: EVAL_CASES[index], calls: [], answer: "" }).pass).toBe(false);
  },
);
