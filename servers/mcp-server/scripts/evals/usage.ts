import type { AddUsageProps, Usage, UsageLineProps } from "./usage.types.ts";

/** No tokens yet. */
export const NO_USAGE: Usage = {
  input_tokens: 0,
  output_tokens: 0,
  cache_read_input_tokens: 0,
  cache_creation_input_tokens: 0,
};

/** The token counts with one more response's added. */
export function addUsage({ total, usage }: AddUsageProps): Usage {
  return {
    input_tokens: total.input_tokens + usage.input_tokens,
    output_tokens: total.output_tokens + usage.output_tokens,
    cache_read_input_tokens: total.cache_read_input_tokens + (usage.cache_read_input_tokens ?? 0),
    cache_creation_input_tokens:
      total.cache_creation_input_tokens + (usage.cache_creation_input_tokens ?? 0),
  };
}

/**
 * One line of the summary: the tokens sent and written, and how much of what
 * was sent came from the prompt cache. The three parts add up to everything
 * sent. A run that reads nothing from the cache pays full price for every
 * resent token, so 0% here means caching has stopped working.
 */
export function usageLine({ label, usages }: UsageLineProps): string {
  const total = usages.reduce((sum, usage) => addUsage({ total: sum, usage }), NO_USAGE);
  const read = total.cache_read_input_tokens;
  const written = total.cache_creation_input_tokens;
  const sent = total.input_tokens + read + written;
  const share = (tokens: number): string => `${sent ? Math.round((100 * tokens) / sent) : 0}%`;
  return `${label}: ${sent.toLocaleString("en")} tokens in (${share(read)} read from the cache, ${share(written)} written to it, ${share(total.input_tokens)} not cached), ${total.output_tokens.toLocaleString("en")} out`;
}
