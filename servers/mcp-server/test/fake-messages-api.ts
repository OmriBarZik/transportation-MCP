import Anthropic from "@anthropic-ai/sdk";
import type { FakeReply, FakeRequest } from "./fake-messages-api.types.ts";

/** True for a request the fake API can answer. */
function isRequest(body: unknown): body is FakeRequest {
  return (
    typeof body === "object" &&
    body !== null &&
    "model" in body &&
    typeof body.model === "string" &&
    "messages" in body &&
    Array.isArray(body.messages)
  );
}

/**
 * A Messages API on this computer, so the real SDK client can be tested
 * without calling a model. It gives the replies in order and keeps every
 * request it got.
 */
export class FakeMessagesApi {
  readonly requests: FakeRequest[] = [];
  readonly client: Anthropic;
  readonly #replies: FakeReply[];
  readonly #server: Bun.Server<undefined>;

  /** Start the API with the replies it will give. */
  constructor(replies: FakeReply[]) {
    this.#replies = [...replies];
    this.#server = Bun.serve({
      port: 0,
      routes: { "/v1/messages": { POST: (request) => this.#answer(request) } },
    });
    this.client = new Anthropic({
      apiKey: "fake",
      baseURL: `http://127.0.0.1:${this.#server.port}`,
      maxRetries: 0,
    });
  }

  /** Stop the API. */
  async stop(): Promise<void> {
    await this.#server.stop(true);
  }

  /** The next reply, as the Messages API words it. */
  async #answer(request: Request): Promise<Response> {
    const body: unknown = await request.json();
    const reply = this.#replies.shift();
    if (!isRequest(body) || !reply) {
      return new Response("unexpected request", { status: 400 });
    }
    this.requests.push(body);
    const { tool, text = "", usage = {} } = reply;
    return Response.json({
      id: `msg_${this.requests.length}`,
      type: "message",
      role: "assistant",
      model: body.model,
      content: tool
        ? [{ type: "tool_use", id: `toolu_${this.requests.length}`, name: tool, input: {} }]
        : [{ type: "text", text }],
      stop_reason: tool ? "tool_use" : "end_turn",
      stop_sequence: null,
      usage: { input_tokens: 0, output_tokens: 0, ...usage },
    });
  }
}
