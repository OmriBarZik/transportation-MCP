/** A response the fake API gives: text ends the turn, a tool name calls it. */
export type FakeReply = {
  text?: string;
  tool?: string;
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
