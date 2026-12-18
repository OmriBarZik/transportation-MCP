/** Message of any thrown value (`unknown` in a catch block) without an unsafe cast. */
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Stack (or message) of any thrown value, for fatal logs. */
export function errorStack(error: unknown): string {
  return error instanceof Error ? (error.stack ?? error.message) : String(error);
}

/** An error caused by the tool input (shown to the model as-is, without the "upstream" prefix). */
export class UserError extends Error {}
