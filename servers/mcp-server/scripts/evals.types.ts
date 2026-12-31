import type Anthropic from "@anthropic-ai/sdk";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import type { EvalCase } from "./evals/cases.types.ts";
import type { EvalCall } from "./evals/grade.types.ts";
import type { JudgeItem, JudgeOutcomes } from "./evals/judge-batch.types.ts";
import type { JudgeVerdict } from "./evals/judge.types.ts";
import type { FailureClass } from "./evals/retry.types.ts";
import type { Attempt, ResultRow, SavedAnswer } from "./evals/rows.types.ts";
import type { Usage } from "./evals/usage.types.ts";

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
  /** The model that grades the answers: never the model under test. */
  judgeModel: string;
  judgeEffort: "low" | "medium" | "high" | "xhigh" | "max";
  /** Judge each answer right away at full price, not in a batch at half price. */
  judgeNow: boolean;
  /** Ask no question: only score the answers that were saved before. */
  judgeOnly: boolean;
  /** Judge made-up wrong answers instead of running the cases, to check the judge fails them. */
  calibrateJudge: boolean;
};

/** What the model reads of a tool result. */
export type ToolOutput = { text: string; isError: boolean };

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
  mcp: Pick<Client, "callTool">;
  tools: Anthropic.Beta.Messages.BetaTool[];
  system: string;
  options: EvalOptions;
};

export type RunCaseProps = RunContext & { testCase: EvalCase; signal: AbortSignal };

export type AnswerCaseProps = RunContext & { rep: number; testCase: EvalCase };

/** An answer as it is saved, and its trace (written to traces/). */
export type AnsweredCase = { saved: SavedAnswer; trace: TraceTurn[] };

export type SystemPromptProps = { instructions: string | undefined; skill: string | undefined };

export type SummaryProps = {
  rows: ResultRow[];
  /** Answers with no verdict yet. */
  waiting: number;
  errors: number;
};

export type ScoredRowProps = {
  saved: SavedAnswer;
  verdict: JudgeVerdict;
  /** The judge's effort. */
  effort: string;
  tier: ResultRow["meta"]["judge_tier"];
};

export type JudgeAnswerProps = { anthropic: Anthropic; options: EvalOptions; item: JudgeItem };

export type JudgeNowProps<Item> = JudgeOutcomes<Item> & {
  anthropic: Anthropic;
  options: EvalOptions;
  items: Item[];
};

/** Where a run writes its lines, and how it waits. */
export type RunOutput = {
  print: (line: string) => void;
  sleep: (milliseconds: number) => Promise<void>;
};

export type JudgeAllProps<Item> = JudgeNowProps<Item> & RunOutput & { log: URL };

/** A saved answer on its way to the judge. */
export type SavedItem = JudgeItem & { saved: SavedAnswer };

export type AttemptFailureProps = {
  attempt: Attempt;
  failureClass: FailureClass;
  message: string;
};

export type AskAllProps = RunContext & {
  queue: { testCase: EvalCase; rep: number }[];
  variantDir: URL;
  onFailure: (props: AttemptFailureProps) => Promise<void>;
  print: RunOutput["print"];
};

export type JudgeSavedProps = RunOutput & {
  anthropic: Anthropic;
  options: EvalOptions;
  cases: readonly EvalCase[];
  variantDir: URL;
  onFailure: AskAllProps["onFailure"];
};

/** The MCP server as the attempts use it. */
export type Connection = Pick<RunContext, "tools" | "system"> & {
  mcp: Pick<Client, "callTool" | "close">;
};

/** A made-up answer that the judge must fail, for --calibrate-judge. */
export type CalibrationAnswer = { kind: string; answer: string };

export type CalibrateJudgeProps = RunOutput & {
  options: EvalOptions;
  cases: readonly EvalCase[];
  anthropic: Anthropic;
  /** The directory that holds one directory per variant. */
  flowDir: URL;
};

export type RunEvalsProps = CalibrateJudgeProps & { connect: () => Promise<Connection> };
