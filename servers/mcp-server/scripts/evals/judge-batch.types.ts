import type Anthropic from "@anthropic-ai/sdk";
import type { EvalCase } from "./cases.types.ts";
import type { EvalCall } from "./grade.types.ts";
import type { batchLine } from "./judge-batch.ts";
import type { JudgeVerdict } from "./judge.types.ts";
import type { FailureClass } from "./retry.types.ts";

/** An answer for the judge to read. The key names it in the batch. */
export type JudgeItem = {
  key: string;
  testCase: EvalCase;
  calls: EvalCall[];
  answer: string;
};

/** A batch that was sent, as the log keeps it. */
export type SentBatch = NonNullable<(typeof batchLine.infer)["sent"]>;

export type JudgeVerdictProps<Item> = { item: Item; verdict: JudgeVerdict; effort: string };

export type JudgeFailureProps<Item> = {
  item: Item;
  failureClass: FailureClass;
  message: string;
};

/** What to do with each answer once the judge has read it, or could not. */
export type JudgeOutcomes<Item> = {
  onVerdict: (props: JudgeVerdictProps<Item>) => Promise<void>;
  onFailure: (props: JudgeFailureProps<Item>) => Promise<void>;
};

export type JudgeInBatchProps<Item extends JudgeItem> = JudgeOutcomes<Item> & {
  anthropic: Anthropic;
  /** Where sent batches are written down, so a later run finds them. */
  log: URL;
  items: Item[];
  model: string;
  effort: "low" | "medium" | "high" | "xhigh" | "max";
  print: (line: string) => void;
  sleep: (milliseconds: number) => Promise<void>;
};

export type SendBatchProps = {
  anthropic: Anthropic;
  log: URL;
  items: JudgeItem[];
  model: string;
  effort: "low" | "medium" | "high" | "xhigh" | "max";
  tries: number;
};

export type BatchEndedProps = {
  anthropic: Anthropic;
  batch: SentBatch;
  log: URL;
  print: (line: string) => void;
  sleep: (milliseconds: number) => Promise<void>;
};

export type ReadResultProps = {
  result: Anthropic.Messages.MessageBatchResult;
  batch: SentBatch;
  item: JudgeItem;
};

/** What one result of a batch comes to. */
export type BatchOutcome =
  | { kind: "verdict"; verdict: JudgeVerdict }
  | { kind: "again" }
  | { kind: "failure"; failureClass: FailureClass; message: string };
