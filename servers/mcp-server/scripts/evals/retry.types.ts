/** Why an attempt failed before it could be scored. */
export type FailureClass =
  "timeout" | "api_error" | "tool_error" | "model_mismatch" | "judge_error";

export type AttemptErrorProps = { message: string; failureClass: FailureClass };

export type WithRetryProps<Response> = { send: () => Promise<Response>; signal: AbortSignal };
