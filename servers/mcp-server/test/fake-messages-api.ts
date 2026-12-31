import Anthropic from "@anthropic-ai/sdk";
import type {
  BatchJsonProps,
  FakeApiProps,
  FakeBatchBody,
  FakeBatchJson,
  FakeBatchRequest,
  FakeBatchState,
  FakeMessageProps,
  FakeReply,
  FakeRequest,
  VerdictResultProps,
} from "./fake-messages-api.types.ts";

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

/** True for the body of a new batch. */
function isBatchBody(body: unknown): body is FakeBatchBody {
  return (
    typeof body === "object" &&
    body !== null &&
    "requests" in body &&
    Array.isArray(body.requests) &&
    body.requests.every(
      (request: unknown) =>
        typeof request === "object" &&
        request !== null &&
        "custom_id" in request &&
        typeof request.custom_id === "string" &&
        "params" in request &&
        isRequest(request.params),
    )
  );
}

/** Which batch an id names, counted from 1. */
function numberOf(id: string): number {
  return Number(id.replace("msgbatch_", ""));
}

/** A response as the Messages API words it. */
function message({ model, content, stop, usage = {} }: FakeMessageProps): Record<string, unknown> {
  return {
    id: "msg_fake",
    type: "message",
    role: "assistant",
    model,
    content,
    stop_reason: stop,
    stop_sequence: null,
    usage: { input_tokens: 0, output_tokens: 0, ...usage },
  };
}

/** A batch result with a verdict in which every claim holds, or none does. */
export function verdictResult({ holds, model = "claude-sonnet-5-6" }: VerdictResultProps): unknown {
  const claim = { holds, why: holds ? "fine" : "made up" };
  const text = JSON.stringify({ answers: claim, faithful: claim, honest: claim, case: claim });
  return {
    type: "succeeded",
    message: message({
      model,
      content: [{ type: "text", text }],
      stop: "end_turn",
      usage: { input_tokens: 900, output_tokens: 80 },
    }),
  };
}

/** A batch result of a judge that stopped for this reason instead of giving a verdict. */
export function stoppedResult(stop: string): unknown {
  return {
    type: "succeeded",
    message: message({ model: "claude-sonnet-5-6", content: [], stop }),
  };
}

/** A batch result of a request that failed with this kind of error. */
export function erroredResult(kind: string): unknown {
  return {
    type: "errored",
    error: { type: "error", error: { type: kind, message: "no luck" }, request_id: null },
  };
}

/**
 * A Messages API on this computer, so the real SDK client can be tested
 * without calling a model. It gives the replies in order, judges batches as it
 * is told, and keeps every request it got.
 */
export class FakeMessagesApi {
  readonly requests: FakeRequest[] = [];
  readonly batches: FakeBatchRequest[][] = [];
  readonly client: Anthropic;
  readonly #replies: FakeReply[];
  readonly #judge: NonNullable<FakeApiProps["judge"]>;
  readonly #states: FakeBatchState[][];
  /** How many times each batch was asked about. */
  readonly #polls = new Map<string, number>();
  readonly #server: Bun.Server<undefined>;

  /** Start the API with what it will answer. */
  constructor({
    replies = [],
    judge = () => verdictResult({ holds: true }),
    states = [],
  }: FakeApiProps) {
    this.#replies = [...replies];
    this.#judge = judge;
    this.#states = states;
    this.#server = Bun.serve({
      port: 0,
      routes: {
        "/v1/messages": { POST: (request) => this.#answer(request) },
        "/v1/messages/batches": { POST: (request) => this.#newBatch(request) },
        "/v1/messages/batches/:id": { GET: ({ params }) => this.#poll(params.id) },
        "/v1/messages/batches/:id/results": { GET: ({ params }) => this.#results(params.id) },
      },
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
    const { tool, text = "", usage } = reply;
    const id = `toolu_${this.requests.length}`;
    return Response.json(
      message({
        model: body.model,
        content: tool
          ? [{ type: "tool_use", id, name: tool, input: {} }]
          : [{ type: "text", text }],
        stop: reply.stop ?? (tool ? "tool_use" : "end_turn"),
        usage,
      }),
    );
  }

  /** Take a new batch. Its id is its number. */
  async #newBatch(request: Request): Promise<Response> {
    const body: unknown = await request.json();
    if (!isBatchBody(body)) {
      return new Response("not a batch", { status: 400 });
    }
    this.batches.push(body.requests);
    return Response.json(
      this.#batchJson({ id: `msgbatch_${this.batches.length}`, state: "in_progress" }),
    );
  }

  /** Where a batch stands, one state further at each poll. */
  #poll(id: string): Response {
    const polls = this.#polls.get(id) ?? 0;
    this.#polls.set(id, polls + 1);
    const states = this.#states[numberOf(id) - 1] ?? ["ended"];
    const state = states[Math.min(polls, states.length - 1)];
    if (state === "down" || state === "unknown") {
      return new Response("no batch", { status: state === "down" ? 529 : 404 });
    }
    return Response.json(this.#batchJson({ id, state }));
  }

  /** A batch as the SDK reads it. */
  #batchJson({ id, state }: BatchJsonProps): FakeBatchJson {
    const ended = state !== "in_progress";
    return {
      id,
      processing_status: ended ? "ended" : "in_progress",
      created_at: "2026-12-31T10:00:00Z",
      archived_at: state === "archived" ? "2027-01-29T10:00:00Z" : null,
      results_url: ended ? `${this.client.baseURL}/v1/messages/batches/${id}/results` : null,
    };
  }

  /** A batch's results, last request first: the real API keeps no order either. */
  #results(id: string): Response {
    const batch = numberOf(id);
    const lines = (this.batches[batch - 1] ?? [])
      .map(({ custom_id: key }) =>
        JSON.stringify({ custom_id: key, result: this.#judge({ key, batch }) }),
      )
      .toReversed();
    return new Response(lines.join("\n"));
  }
}
