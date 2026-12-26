import type { EvalCase } from "./cases.types.ts";

/**
 * One tool call of a run: its name, its arguments, the text the model read,
 * and that text as parsed JSON (when it was JSON).
 */
export type EvalCall = {
  name: string;
  args: Record<string, unknown>;
  text?: string;
  result?: unknown;
};

export type GradeRunProps = { testCase: EvalCase; calls: EvalCall[]; answer: string };

/** A case and the tool calls of its run, for the checks that don't read the answer. */
export type CaseCallsProps = { testCase: EvalCase; calls: EvalCall[] };

/**
 * The checks every run is scored on, each 1 (passed, or did not apply) or 0.
 * `pass` is all of them but `grounded`, which is a diagnostic until it is
 * calibrated (a model can rightly work out a time that no tool returned).
 */
export type EvalScores = {
  pass: number;
  tools: number;
  args: number;
  board: number;
  language: number;
  trust: number;
  grounded: number;
};

/** How one run did: a score per check, and the failed checks in words. */
export type EvalGrade = { id: string; pass: boolean; scores: EvalScores; failures: string[] };

export type MatchesProps = { value: unknown; expected: string | number | boolean | RegExp };

export type InventedTimesProps = { calls: EvalCall[]; answer: string; question: string };
