import type { EvalCase } from "../scripts/evals/cases.types.ts";
import type { JudgeResponse, JudgeScores } from "../scripts/evals/judge.types.ts";

/** A verdict the judge could return and the scores it should give. */
export type ScoredVerdictCase = {
  name: string;
  testCase: EvalCase;
  verdict: Record<string, { holds: boolean; why: string }>;
  scores: JudgeScores;
};

/** A judge response that must be an error, and words its error holds. */
export type BadVerdictCase = { name: string; response: JudgeResponse; error: string };

export type FakeResponseProps = {
  verdict: string | Record<string, unknown>;
  stop?: JudgeResponse["stop_reason"];
  model?: string;
};
