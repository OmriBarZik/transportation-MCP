import { HEALTH_PATH } from "@transit/internal";
import { silentLogger } from "@transit/logger";
import { silentUpstreamRecorder, timed } from "@transit/metrics";
import type { Logger } from "@transit/logger";
import type {
  CacheEntry,
  CurlbusRelayProps,
  UpstreamReply,
  JsonResponseProps,
} from "./relay.types.ts";

const STOP_CODE = /^\d{1,6}$/;
const USER_AGENT =
  "israel-transit-curlbus-relay/0.1 (+https://github.com/OmriBarZik/transportation-MCP)";
const MAX_CACHE_ENTRIES = 2000;
/**
 * Largest curlbus reply relayed (real ones are a few KB). Bounds what one
 * reply, and so the cache, can hold if the upstream misbehaves.
 */
const MAX_UPSTREAM_BYTES = 1024 * 1024;

/** The upstream body as text, or an error once it passes `MAX_UPSTREAM_BYTES`. */
async function readUpstreamText(upstream: Response): Promise<string> {
  const tooLarge = new Error(`reply larger than ${MAX_UPSTREAM_BYTES} bytes`);
  if (Number(upstream.headers.get("content-length") ?? 0) > MAX_UPSTREAM_BYTES) {
    await upstream.body?.cancel();
    throw tooLarge;
  }
  if (!upstream.body) {
    return "";
  }
  const body: ReadableStream<Uint8Array> = upstream.body;
  const chunks: Uint8Array[] = [];
  let total = 0;
  // Leaving the loop early (the throw) cancels the stream.
  for await (const chunk of body) {
    total += chunk.byteLength;
    if (total > MAX_UPSTREAM_BYTES) {
      throw tooLarge;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** A Retry-After value passed on only when it is seconds or an HTTP date (nothing else gets through). */
export function cleanRetryAfter(value: string | null): string | undefined {
  const trimmed = value?.trim() ?? "";
  if (/^\d{1,7}$/.test(trimmed)) {
    return trimmed;
  }
  return /^[A-Za-z]{3}, \d{2} [A-Za-z]{3} \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(trimmed)
    ? trimmed
    : undefined;
}

/** A JSON response with a status code. */
function jsonResponse({ status, body, retryAfter }: JsonResponseProps): Response {
  const headers = new Headers({
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  if (retryAfter) {
    headers.set("Retry-After", retryAfter);
  }
  return new Response(body, { status, headers });
}

/** 405 for anything but GET. */
function methodNotAllowed(): Response {
  return jsonResponse({ status: 405, body: errorBody("Only GET is supported") });
}

/** Fallback for paths no route matches (`Bun.serve({ fetch })`). */
export function notFound(): Response {
  return jsonResponse({ status: 404, body: errorBody("Not found. Use GET /stops/<stop_code>") });
}

/** curlbus-shaped error body, so the MCP server parses relay and upstream errors the same way. */
function errorBody(message: string): string {
  return JSON.stringify({ errors: [message] });
}

/**
 * The curlbus relay: the only process that talks to curlbus.app. It exposes
 * `GET /stops/<stop_code>` and `GET /internal/health`, validates the stop code, caches
 * each stop's reply for a few seconds (shared by every MCP server instance)
 * and de-duplicates concurrent requests for the same stop.
 */
export class CurlbusRelay {
  private readonly options: CurlbusRelayProps;
  private readonly cache = new Map<string, CacheEntry>();
  private readonly inflight = new Map<string, Promise<UpstreamReply>>();
  private readonly logger: Logger;

  constructor(options: CurlbusRelayProps) {
    this.options = { ...options, curlbusUrl: options.curlbusUrl.replace(/\/$/, "") };
    this.logger = options.logger ?? silentLogger();
  }

  /**
   * Routes for `Bun.serve({ routes })`: Bun's router matches the paths and
   * extracts `:code`; the handlers only check the method and the code itself.
   */
  routes() {
    return {
      [HEALTH_PATH]: (request: Request) => {
        if (this.options.guard.blocks(request)) {
          return notFound();
        }
        return request.method === "GET"
          ? jsonResponse({ status: 200, body: JSON.stringify({ ok: true }) })
          : methodNotAllowed();
      },
      // Any other internal path: the same 404 as a path that doesn't exist.
      "/internal/*": (request: Request) => {
        this.options.guard.blocks(request);
        return notFound();
      },
      "/stops/:code": async (request: Bun.BunRequest<"/stops/:code">) =>
        request.method === "GET" ? await this.stop(request.params.code) : methodNotAllowed(),
    };
  }

  /** `GET /stops/:code`: the stop's curlbus reply (status and body unchanged). */
  async stop(stopCode: string): Promise<Response> {
    if (!STOP_CODE.test(stopCode)) {
      return jsonResponse({
        status: 400,
        body: errorBody("Invalid stop code: use the 1-6 digit code on the stop sign"),
      });
    }
    const reply = await this.stopReply(stopCode);
    this.logger.debug("stop reply", { stopCode, status: reply.status });
    return jsonResponse({ status: reply.status, body: reply.body, retryAfter: reply.retryAfter });
  }

  /** Cached reply for a stop, or one shared upstream call. */
  async stopReply(stopCode: string): Promise<UpstreamReply> {
    const hit = this.cache.get(stopCode);
    if (hit && hit.expires > Date.now()) {
      return hit.reply;
    }
    const pending = this.inflight.get(stopCode);
    if (pending) {
      return await pending;
    }
    const loading = this.fetchAndCache(stopCode);
    this.inflight.set(stopCode, loading);
    try {
      return await loading;
    } finally {
      this.inflight.delete(stopCode);
    }
  }

  /** Call curlbus and cache non-5xx replies (a 4xx "invalid stop" is cached too). */
  private async fetchAndCache(stopCode: string): Promise<UpstreamReply> {
    const reply = await this.fetchUpstream(stopCode);
    if (reply.status < 500) {
      if (this.cache.size >= MAX_CACHE_ENTRIES) {
        const oldestKey = this.cache.keys().next().value;
        if (oldestKey !== undefined) {
          this.cache.delete(oldestKey);
        }
      }
      this.cache.set(stopCode, {
        reply,
        expires: Date.now() + this.options.cacheSeconds * 1000,
      });
    }
    return reply;
  }

  /** GET <curlbus>/<stop_code> as JSON; network failures become a 502 reply. */
  private async fetchUpstream(stopCode: string): Promise<UpstreamReply> {
    const url = `${this.options.curlbusUrl}/${stopCode}`;
    try {
      // Counted: only the calls that reach curlbus (cache misses), by result.
      const upstream = await timed({
        recorder: this.options.upstream ?? silentUpstreamRecorder,
        target: { service: "curlbus", endpoint: "/:stop_code" },
        run: async () =>
          await fetch(url, {
            headers: { Accept: "application/json", "User-Agent": USER_AGENT },
            signal: AbortSignal.timeout(this.options.upstreamTimeoutMs),
          }),
        statusOf: (response) => response.status,
      });
      const retryAfter = cleanRetryAfter(upstream.headers.get("retry-after"));
      return { status: upstream.status, body: await readUpstreamText(upstream), retryAfter };
    } catch (error) {
      const message = `curlbus upstream failed: ${error instanceof Error ? error.message : String(error)}`;
      this.logger.warn("curlbus upstream failed", { stopCode, error });
      return { status: 502, body: errorBody(message) };
    }
  }
}
