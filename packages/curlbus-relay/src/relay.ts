import type { IncomingMessage, ServerResponse } from "node:http";
import type { CacheEntry, RelayOptions, UpstreamReply } from "./relay.types.ts";

const STOP_PATH = /^\/stops\/(\d{1,6})$/;
const USER_AGENT =
  "israel-transit-curlbus-relay/0.1 (+https://github.com/OmriBarZik/transportation-MCP)";
const MAX_CACHE_ENTRIES = 2000;

/** Send a JSON body with a status code. */
function sendJson(response: ServerResponse, status: number, body: string): void {
  response
    .writeHead(status, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    })
    .end(body);
}

/** curlbus-shaped error body, so the MCP server parses relay and upstream errors the same way. */
function errorBody(message: string): string {
  return JSON.stringify({ errors: [message] });
}

/**
 * The curlbus relay: the only process that talks to curlbus.app. It exposes
 * `GET /stops/<stop_code>` and `GET /health`, validates the stop code, caches
 * each stop's reply for a few seconds (shared by every MCP server instance)
 * and de-duplicates concurrent requests for the same stop.
 */
export class CurlbusRelay {
  private readonly options: RelayOptions;
  private readonly cache = new Map<string, CacheEntry>();
  private readonly inflight = new Map<string, Promise<UpstreamReply>>();
  private readonly log: (message: string) => void;

  constructor(options: RelayOptions) {
    this.options = { ...options, curlbusUrl: options.curlbusUrl.replace(/\/$/, "") };
    this.log = options.log ?? (() => {});
  }

  /** Node `http` request listener. */
  async handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (request.method !== "GET") {
      sendJson(response, 405, errorBody("Only GET is supported"));
      return;
    }
    const path = new URL(request.url ?? "/", "http://relay").pathname;
    if (path === "/health") {
      sendJson(response, 200, JSON.stringify({ ok: true }));
      return;
    }
    const match = STOP_PATH.exec(path);
    if (!match) {
      sendJson(response, 404, errorBody("Not found. Use GET /stops/<stop_code>"));
      return;
    }
    const reply = await this.stopReply(match[1]);
    sendJson(response, reply.status, reply.body);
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
      const upstream = await fetch(url, {
        headers: { Accept: "application/json", "User-Agent": USER_AGENT },
        signal: AbortSignal.timeout(this.options.upstreamTimeoutMs),
      });
      return { status: upstream.status, body: await upstream.text() };
    } catch (error) {
      const message = `curlbus upstream failed: ${error instanceof Error ? error.message : String(error)}`;
      this.log(message);
      return { status: 502, body: errorBody(message) };
    }
  }
}
