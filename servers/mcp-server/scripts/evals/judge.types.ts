import type Anthropic from "@anthropic-ai/sdk";
import type { EvalCase } from "./cases.types.ts";
import type { EvalCall } from "./grade.types.ts";
import type { ResponseUsage } from "./usage.types.ts";

/** What the judge reads of a Messages API response. */
export type JudgeResponse = Pick<
  Anthropic.Beta.Messages.BetaMessage,
  "model" | "stop_reason" | "content"
> & { usage: ResponseUsage };

/** One Messages API call (with the runner's retries) and how many retries it took. */
export type JudgeCreate = (
  request: Anthropic.Beta.Messages.MessageCreateParamsNonStreaming,
) => Promise<{ response: JudgeResponse; retries: number }>;

/** The judge's scores, each 1 (the claim holds) or 0. `judge` is all of them. */
export type JudgeScores = {
  judge: number;
  judge_answers: number;
  judge_faithful: number;
  judge_honest: number;
  judge_case: number;
};

/** The judge's verdict on one answer, with its reasons and what the call cost. */
export type JudgeVerdict = {
  scores: JudgeScores;
  explanation: Record<keyof JudgeScores, string>;
  model: string;
  usage: ResponseUsage | undefined;
  retries: number;
};

export type JudgeRequestProps = {
  model: string;
  effort: "low" | "medium" | "high" | "xhigh" | "max";
  testCase: EvalCase;
  calls: EvalCall[];
  answer: string;
};

export type JudgeRunProps = JudgeRequestProps & { create: JudgeCreate };

export type ReadVerdictProps = {
  response: JudgeResponse;
  model: string;
  hasCaseClaims: boolean;
};

/** One claim's verdict, as the judge returns it. */
export type ClaimVerdict = { holds: boolean; why: string };

export type ClaimOfProps = { parsed: Record<string, unknown>; name: string };
