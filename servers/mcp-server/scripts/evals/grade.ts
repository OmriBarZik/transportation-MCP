import type {
  CaseCallsProps,
  EvalCall,
  EvalGrade,
  EvalScores,
  GradeRunProps,
  InventedTimesProps,
  MatchesProps,
} from "./grade.types.ts";

/** Tools only the view may call: a model never should. */
const APP_ONLY_TOOLS = ["refresh_stop_board", "refresh_trip", "refresh_line_map", "refresh_routes"];
/** Words that tell the rider an answer is an estimate or the timetable, not live. */
const NOT_LIVE_WORDS =
  /estimat|planned|schedul|timetable|approximate|משוער|מוערך|הערכה|מתוכנן|לוח הזמנים|לפי הלוח/i;
/** A clock time in an answer or a tool result: 7:05, 07:05, 23:59. */
const CLOCK = /\b([01]?\d|2[0-3]):([0-5]\d)\b/g;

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

/** Every clock time in a text, as HH:MM. */
function clockTimes(text: string): string[] {
  return [...text.matchAll(CLOCK)].map(
    (match) => `${match[1].padStart(2, "0")}:${match[2] ?? "00"}`,
  );
}

/**
 * Clock times the answer gives that appear in no tool result and not in the
 * question: likely invented. Empty when the answer is grounded.
 */
export function inventedTimes({ calls, answer, question }: InventedTimesProps): string[] {
  const known = new Set([
    ...clockTimes(question),
    ...calls.flatMap((call) => clockTimes(call.text ?? "")),
  ]);
  return [...new Set(clockTimes(answer))].filter((time) => !known.has(time));
}

/** The failures of the tool checks: which tools were called, how often, and which never. */
function toolFailures({ testCase, calls }: CaseCallsProps): string[] {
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
  if (expect.maxCalls !== undefined && calls.length > expect.maxCalls) {
    failures.push(`made ${calls.length} tool calls (most allowed: ${expect.maxCalls})`);
  }
  return failures;
}

/** The failures of the argument checks. */
function argFailures({ testCase, calls }: CaseCallsProps): string[] {
  const failures: string[] = [];
  for (const { tool, match } of testCase.expect.args ?? []) {
    const allowed = tool.split("|");
    const found = calls.some(
      (call) =>
        allowed.includes(call.name) &&
        Object.entries(match).every(([key, expected]) =>
          matches({ value: call.args[key], expected }),
        ),
    );
    if (!found) {
      const shown = JSON.stringify(match, (_key, value: unknown) =>
        value instanceof RegExp ? String(value) : value,
      );
      failures.push(`no ${tool} call with ${shown}`);
    }
  }
  return failures;
}

/** The failures of the view checks: each view at most once, and the stop board last when the case wants it. */
function boardFailures({ testCase, calls }: CaseCallsProps): string[] {
  const names = calls.map((call) => call.name);
  const timesOf = (view: string): number => names.filter((name) => name === view).length;
  const failures = ["show_stop_view", "show_routes"]
    .filter((view) => timesOf(view) > 1)
    .map((view) => `called ${view} ${timesOf(view)} times`);
  if (
    testCase.expect.boardLast &&
    (timesOf("show_stop_view") !== 1 || names.at(-1) !== "show_stop_view")
  ) {
    failures.push("did not end with show_stop_view once");
  }
  return failures;
}

/**
 * Grade one run of a case, check by check. Every run is also held to the
 * rules for every answer: no app-only tool, each view at most once, an
 * answer that says when its times are not live, and (as a diagnostic) no
 * clock time that no tool returned.
 */
export function gradeRun({ testCase, calls, answer }: GradeRunProps): EvalGrade {
  const groups = {
    tools: toolFailures({ testCase, calls }),
    args: argFailures({ testCase, calls }),
    board: boardFailures({ testCase, calls }),
    language: (testCase.expect.answer ?? [])
      .filter((pattern) => !pattern.test(answer))
      .map((pattern) => `answer does not match ${String(pattern)}`),
    trust:
      onlyNotLive(calls) && !NOT_LIVE_WORDS.test(answer)
        ? ["answer does not say its times are estimated or planned"]
        : [],
  };
  const invented = inventedTimes({ calls, answer, question: testCase.question });
  const failures = Object.values(groups).flat();
  const scores: EvalScores = {
    pass: failures.length === 0 ? 1 : 0,
    tools: groups.tools.length ? 0 : 1,
    args: groups.args.length ? 0 : 1,
    board: groups.board.length ? 0 : 1,
    language: groups.language.length ? 0 : 1,
    trust: groups.trust.length ? 0 : 1,
    grounded: invented.length ? 0 : 1,
  };
  return {
    id: testCase.id,
    pass: failures.length === 0,
    scores,
    failures: invented.length
      ? [...failures, `times in no tool result (diagnostic): ${invented.join(", ")}`]
      : failures,
  };
}
