import type Anthropic from "@anthropic-ai/sdk";

/** A response the fake API gives: text ends the turn, a tool name calls it. */
export type FakeReply = {
  text?: string;
  tool?: string;
  stop?: string;
  usage?: Record<string, number>;
};

/** A request body the fake API got, as JSON. */
export type FakeRequest = {
  model: string;
  system: unknown;
  tools: unknown;
  messages: unknown[];
  [field: string]: unknown;
};

/** One request of a batch the fake API got. */
export type FakeBatchRequest = { custom_id: string; params: FakeRequest };

/** Which answer of which batch (counted from 1) the fake judge is on. */
export type JudgeResultProps = { key: string; batch: number };

export type FakeApiProps = {
  /** What /v1/messages answers, in order. */
  replies?: FakeReply[];
  /** What the judge makes of one answer in a batch. By default every claim holds. */
  judge?: (props: JudgeResultProps) => unknown;
  /** The states each batch goes through, one per poll. The last one stays. By default a batch has ended. */
  states?: FakeBatchState[][];
};

/** What a poll of a batch finds. `down` is a server that fails, `unknown` a batch of another workspace. */
export type FakeBatchState = "in_progress" | "ended" | "archived" | "down" | "unknown";

export type FakeMessageProps = {
  model: string;
  content: unknown[];
  stop: string;
  usage?: Record<string, number>;
};

export type VerdictResultProps = { holds: boolean; model?: string };

/** The body of a batch, as the SDK sends it. */
export type FakeBatchBody = { requests: FakeBatchRequest[] };

/** The JSON of a batch, as the SDK reads it. */
export type FakeBatchJson = Pick<
  Anthropic.Messages.MessageBatch,
  "id" | "processing_status" | "created_at" | "archived_at" | "results_url"
>;

export type BatchJsonProps = { id: string; state: FakeBatchState };
