import type Anthropic from "@anthropic-ai/sdk";

/** Token counts summed over model calls. `input_tokens` leaves out what the prompt cache read or wrote. */
export type Usage = {
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens: number;
  cache_creation_input_tokens: number;
};

/** The token counts of one response. */
export type ResponseUsage = Pick<Anthropic.Beta.Messages.BetaUsage, keyof Usage>;

export type AddUsageProps = { total: Usage; usage: ResponseUsage };

export type UsageLineProps = { label: string; usages: Usage[] };
