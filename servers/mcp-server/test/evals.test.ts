import { expect, test } from "bun:test";
import { EVAL_CASES } from "../scripts/evals/cases.ts";
import { gradeRun } from "../scripts/evals/grade.ts";
import { TOOLS } from "../src/tools/index.ts";
import type { EvalCall } from "../scripts/evals/grade.types.ts";
import type { GradeCase } from "./evals.test.types.ts";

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
  const testCase = { id: "case", language: "en" as const, question: "?", expect: expected };
  expect(gradeRun({ testCase, calls, answer })).toEqual({
    id: "case",
    pass: failures.length === 0,
    failures,
  });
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

test("eval cases have unique ids and come in Hebrew and English pairs", () => {
  const ids = EVAL_CASES.map((testCase) => testCase.id);
  const hebrew = EVAL_CASES.filter((testCase) => /[\u0590-\u05FF]/.test(testCase.question));
  expect(new Set(ids).size).toBe(ids.length);
  expect(hebrew.map((testCase) => testCase.language)).toEqual(hebrew.map(() => "he"));
  expect(hebrew.length * 2).toBe(EVAL_CASES.length);
});
