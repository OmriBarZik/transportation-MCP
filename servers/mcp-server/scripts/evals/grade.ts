import type { EvalCall, EvalGrade, GradeRunProps, MatchesProps } from "./grade.types.ts";

/** Tools only the view may call: a model never should. */
const APP_ONLY_TOOLS = ["refresh_stop_board"];
/** Words that tell the rider an answer is an estimate or the timetable, not live. */
const NOT_LIVE_WORDS =
  /estimat|planned|schedul|timetable|approximate|משוער|מוערך|הערכה|מתוכנן|לוח הזמנים|לפי הלוח/i;

/** True when one argument matches what the case expects. */
function matches({ value, expected }: MatchesProps): boolean {
  if (expected instanceof RegExp) {
    return typeof value === "string" && expected.test(value);
  }
  return value === expected;
}

/** True for a plain JSON object. */
function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The trust labels of every arrival in a get_stop_arrivals result. */
function trustLabels(result: unknown): unknown[] {
  if (!isObject(result) || !Array.isArray(result.lines)) {
    return [];
  }
  return result.lines.flatMap((line: unknown) =>
    isObject(line) && Array.isArray(line.arrivals)
      ? line.arrivals.map((arrival: unknown) => (isObject(arrival) ? arrival.trust : undefined))
      : [],
  );
}

/**
 * True when every arrival the model was given is an estimate or a timetable
 * slot: then the answer must say so, as the tools' notes ask.
 */
function onlyNotLive(calls: EvalCall[]): boolean {
  const labels = calls
    .filter((call) => call.name === "get_stop_arrivals")
    .flatMap((call) => trustLabels(call.result));
  return labels.length > 0 && labels.every((label) => label === "estimated" || label === "planned");
}

/**
 * Grade one run of a case. Every run is also held to the rules for every
 * answer: no app-only tool, the stop board at most once, and an answer that
 * says when its times are not live.
 */
export function gradeRun({ testCase, calls, answer }: GradeRunProps): EvalGrade {
  const { expect } = testCase;
  const names = calls.map((call) => call.name);
  const failures: string[] = [];
  for (const tool of expect.tools ?? []) {
    if (!names.includes(tool)) {
      failures.push(`did not call ${tool}`);
    }
  }
  for (const group of expect.anyOf ?? []) {
    if (!group.some((tool) => names.includes(tool))) {
      failures.push(`called none of ${group.join(", ")}`);
    }
  }
  for (const tool of [...(expect.notTools ?? []), ...APP_ONLY_TOOLS]) {
    if (names.includes(tool)) {
      failures.push(`called ${tool}`);
    }
  }
  for (const { tool, match } of expect.args ?? []) {
    const allowed = tool.split("|");
    const found = calls.some(
      (call) =>
        allowed.includes(call.name) &&
        Object.entries(match).every(([key, expected]) =>
          matches({ value: call.args[key], expected }),
        ),
    );
    if (!found) {
      failures.push(
        `no ${tool} call with ${JSON.stringify(match, (_key, value: unknown) => (value instanceof RegExp ? String(value) : value))}`,
      );
    }
  }
  const boards = names.filter((name) => name === "show_stop_view").length;
  if (boards > 1) {
    failures.push(`called show_stop_view ${boards} times`);
  }
  if (expect.boardLast && (boards !== 1 || names.at(-1) !== "show_stop_view")) {
    failures.push("did not end with show_stop_view once");
  }
  if (expect.maxCalls !== undefined && calls.length > expect.maxCalls) {
    failures.push(`made ${calls.length} tool calls (most allowed: ${expect.maxCalls})`);
  }
  for (const pattern of expect.answer ?? []) {
    if (!pattern.test(answer)) {
      failures.push(`answer does not match ${String(pattern)}`);
    }
  }
  if (onlyNotLive(calls) && !NOT_LIVE_WORDS.test(answer)) {
    failures.push("answer does not say its times are estimated or planned");
  }
  return { id: testCase.id, pass: failures.length === 0, failures };
}
