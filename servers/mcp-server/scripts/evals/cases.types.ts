/** An argument a tool call must have: an exact value, or text it must match. */
export type ArgMatch = Record<string, string | number | boolean | RegExp>;

/** What a good run of one question does: the tools it calls and what its answer holds. */
export type EvalExpect = {
  /** Tools the run must call (each at least once). */
  tools?: string[];
  /** At least one tool of each group must be called (either of two ways to answer). */
  anyOf?: string[][];
  /** Tools the run must not call. */
  notTools?: string[];
  /** A call of this tool must have these arguments. */
  args?: { tool: string; match: ArgMatch }[];
  /** show_stop_view comes exactly once, as the last tool call. */
  boardLast?: boolean;
  /** At most this many tool calls in the whole run. */
  maxCalls?: number;
  /** The answer must match each of these. */
  answer?: RegExp[];
};

/** One rider question, in Hebrew or English, and what a good run of it does. */
export type EvalCase = {
  id: string;
  language: "he" | "en";
  question: string;
  expect: EvalExpect;
};
