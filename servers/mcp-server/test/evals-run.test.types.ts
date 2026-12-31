import type { EvalOptions } from "../scripts/evals.types.ts";
import type { FakeMessagesApi } from "./fake-messages-api.ts";

export type RunProps = {
  api: FakeMessagesApi;
  /** The directory of the run's files: the same one again for a second run. */
  flowDir: URL;
  options?: Partial<EvalOptions>;
  /** Stop the run (as Ctrl-C would) when it starts to wait for a batch. */
  stopAtWait?: boolean;
  /** Stop the run when it prints a line with these words. */
  stopAtLine?: string;
};

/** What a run left behind and what it said. */
export type RunOutcome = {
  lines: string[];
  /** How many times it connected to the MCP server. */
  connections: number;
  /** What stopped it, when it did not get to its end. */
  stopped: string;
};

/** A judge that gives no verdict, and how the attempt ends up in errors.jsonl. */
export type NoVerdictCase = {
  name: string;
  result: unknown;
  failureClass: string;
  /** How many batches the run sends: 2 when the answer deserves one more try. */
  batches: number;
};
