import type Anthropic from "@anthropic-ai/sdk";
import type { AnswerRequestProps } from "./answer.types.ts";

/** Kept for 5 minutes after its last use: calls of a run come seconds apart. */
const CACHE: Anthropic.Beta.Messages.BetaCacheControlEphemeral = { type: "ephemeral" };

/**
 * One call of the model under test, with two prompt cache marks. The mark on
 * the system prompt covers the tools and the instructions, which every attempt
 * of a run sends alike. The request's own mark covers the conversation so far,
 * which each turn of an attempt sends again. The marks change the price of
 * the tokens, never what the model reads.
 */
export function answerRequest({
  model,
  effort,
  system,
  tools,
  messages,
}: AnswerRequestProps): Anthropic.Beta.Messages.MessageCreateParamsNonStreaming {
  return {
    model,
    max_tokens: 16000,
    cache_control: CACHE,
    system: [{ type: "text", text: system, cache_control: CACHE }],
    tools,
    messages,
    output_config: { effort },
  };
}
