import Anthropic from "@anthropic-ai/sdk";
import type { AttemptErrorProps, FailureClass, WithRetryProps } from "./retry.types.ts";

/** How many times a call that hit a rate limit or an overloaded server is tried again. */
export const MAX_RETRIES = 4;

/** An attempt that failed before it could be scored: it goes to errors.jsonl, never into the score. */
export class AttemptError extends Error {
  readonly failureClass: FailureClass;

  /** An attempt failure and its class. */
  constructor({ message, failureClass }: AttemptErrorProps) {
    super(message);
    this.failureClass = failureClass;
  }
}

/** True for an API error worth trying again: a rate limit, an overloaded or failing server. */
export function isTransient(error: unknown): boolean {
  return (
    error instanceof Anthropic.APIError &&
    (error.status === 429 || (error.status !== undefined && error.status >= 500))
  );
}

/**
 * One Messages API call, tried again with jittered backoff after a rate limit
 * or a server error. Returns the response and how many retries it took.
 */
export async function withRetry<Response>({ send, signal }: WithRetryProps<Response>): Promise<{
  response: Response;
  retries: number;
}> {
  for (let retries = 0; ; retries++) {
    try {
      return { response: await send(), retries };
    } catch (error) {
      if (!isTransient(error) || retries >= MAX_RETRIES || signal.aborted) {
        throw new AttemptError({
          message: error instanceof Error ? error.message : String(error),
          failureClass: signal.aborted ? "timeout" : "api_error",
        });
      }
      await Bun.sleep(2000 * 2 ** retries * (0.5 + Math.random()));
    }
  }
}
