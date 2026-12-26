import type Anthropic from "@anthropic-ai/sdk";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import type { EvalCase } from "./evals/cases.types.ts";
import type { EvalCall, EvalScores } from "./evals/grade.types.ts";

/** How a run is set up, from the command line. */
export type EvalOptions = {
  url: string;
  model: string;
  effort: "low" | "medium" | "high" | "xhigh" | "max";
  skill: boolean;
  only: string[];
  maxTurns: number;
  variant: string;
  reps: number;
  concurrency: number;
  timeoutSeconds: number;
  dryRun: boolean;
};

/** What the model reads of a tool result. */
export type ToolOutput = { text: string; isError: boolean };

/** Token counts of a run, summed over its model calls. */
export type Usage = {
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens: number;
  cache_creation_input_tokens: number;
};

/** One turn of a trace, in the shape the eval report reads. */
export type TraceTurn = {
  role: "system" | "user" | "assistant" | "tool_call" | "tool_result";
  content: string;
  name?: string;
  thinking?: string;
};

/** Everything one run of one case produced, before grading. */
export type CaseRun = {
  calls: EvalCall[];
  answer: string;
  trace: TraceTurn[];
  usage: Usage;
  model: string;
  stopReason: string;
  turns: number;
  retries: number;
  /** The run ended without an answer the grader can read: out of turns. */
  outOfTurns: boolean;
};

/** Shared by every run: the clients, the tools, the system prompt and the settings. */
export type RunContext = {
  anthropic: Anthropic;
  mcp: Client;
  tools: Anthropic.Beta.Messages.BetaTool[];
  system: string;
  options: EvalOptions;
};

export type RunCaseProps = RunContext & { testCase: EvalCase; signal: AbortSignal };

export type AttemptProps = RunContext & { rep: number; testCase: EvalCase };

export type CreateWithRetryProps = {
  anthropic: Anthropic;
  request: Anthropic.Beta.Messages.MessageCreateParamsNonStreaming;
  signal: AbortSignal;
};

/** One row of results.jsonl: a scored attempt of one case. */
export type ResultRow = {
  prompt_id: string;
  rep: number;
  prompt: string;
  tags: string[];
  model: string;
  usage: Usage;
  stop_reason: string;
  status: "ok" | "truncated";
  latency_s: number;
  tool_calls: number;
  grade: EvalScores & { refused: number };
  explanation: { pass: string };
  meta: { run_at: string; turns: number; retries: number; skill: boolean; effort: string };
};

/** Why an attempt failed before it could be scored. */
export type FailureClass = "timeout" | "api_error" | "tool_error" | "model_mismatch";

export type AttemptErrorProps = { message: string; failureClass: FailureClass };

export type SystemPromptProps = { instructions: string | undefined; skill: string | undefined };

export type SummaryProps = { rows: ResultRow[]; errors: number };

/** A scored attempt and its trace (written to traces/). */
export type AttemptResult = { row: ResultRow; trace: TraceTurn[] };

export type AddUsageProps = { total: Usage; usage: Anthropic.Beta.Messages.BetaUsage };
