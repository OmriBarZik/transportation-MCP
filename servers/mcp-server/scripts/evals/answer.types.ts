import type Anthropic from "@anthropic-ai/sdk";

export type AnswerRequestProps = {
  model: string;
  effort: "low" | "medium" | "high" | "xhigh" | "max";
  system: string;
  tools: Anthropic.Beta.Messages.BetaTool[];
  /** The attempt so far: the question, then each response and its tool results. */
  messages: Anthropic.Beta.Messages.BetaMessageParam[];
};
