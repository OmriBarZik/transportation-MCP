import type { EvalCase } from "./cases.types.ts";

/** One tool call of a run: its name, its arguments, and its result as parsed JSON (if it was JSON). */
export type EvalCall = { name: string; args: Record<string, unknown>; result?: unknown };

export type GradeRunProps = { testCase: EvalCase; calls: EvalCall[]; answer: string };

/** How one run did: passed, or the checks it failed, in words. */
export type EvalGrade = { id: string; pass: boolean; failures: string[] };

export type MatchesProps = { value: unknown; expected: string | number | boolean | RegExp };
