import type Anthropic from "@anthropic-ai/sdk";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import type { EvalCase } from "./evals/cases.types.ts";

/** How a run is set up, from the command line. */
export type EvalOptions = {
  url: string;
  model: string;
  effort: "low" | "medium" | "high" | "xhigh" | "max";
  skill: boolean;
  only: string[];
  maxTurns: number;
  json: boolean;
  dryRun: boolean;
};

export type RunCaseProps = {
  anthropic: Anthropic;
  mcp: Client;
  tools: Anthropic.Beta.Messages.BetaTool[];
  system: string;
  options: EvalOptions;
  testCase: EvalCase;
};

export type SystemPromptProps = { instructions: string | undefined; skill: string | undefined };

/** What the model reads of a tool result. */
export type ToolOutput = { text: string; isError: boolean };
