import type { GuardRequestProps } from "./request-guard.types.ts";

/**
 * A 403 response when the request must be refused, otherwise `undefined`.
 *
 * DNS-rebinding protection for the MCP endpoint (the MCP spec requires servers
 * to validate `Origin`). The SDK's own option is deprecated in favour of doing
 * it in front of the transport, which is this.
 *
 * - `Origin`: MCP clients (Claude Code, Claude Desktop, SDKs) send none; a
 *   browser always does. A request with an `Origin` that is not allowed is
 *   refused, so a web page cannot drive the server through the victim's
 *   browser (e.g. via an SSH tunnel on localhost).
 * - `Host`: when allowed hosts are configured, any other `Host` is refused, so
 *   a rebound DNS name cannot reach the server under a name it doesn't serve.
 */
export function guardRequest({ request, allowed }: GuardRequestProps): Response | undefined {
  const origin = request.headers.get("origin");
  if (origin !== null && !allowed.allowedOrigins.includes(origin.toLowerCase())) {
    return forbidden(`origin not allowed: ${origin}`);
  }
  if (allowed.allowedHosts.length > 0) {
    const host = hostnameOf(request.headers.get("host"));
    if (host === undefined || !allowed.allowedHosts.includes(host)) {
      return forbidden(`host not allowed: ${request.headers.get("host") ?? "(none)"}`);
    }
  }
  return undefined;
}

/**
 * A redirect to the website when a person opens `/mcp` in a browser, otherwise
 * `undefined`. The website is at `/` of the same hostname (the tunnel sends
 * only `/mcp` here). A browser asks for `text/html`; MCP clients ask for JSON
 * or an event stream, and never for a page.
 */
export function redirectBrowser(request: Request): Response | undefined {
  const accept = request.headers.get("accept")?.toLowerCase() ?? "";
  if (
    request.method !== "GET" ||
    !accept.includes("text/html") ||
    accept.includes("text/event-stream")
  ) {
    return undefined;
  }
  // Temporary and never stored: the same address must keep answering MCP clients.
  return new Response(null, {
    status: 302,
    headers: { Location: "/", "Cache-Control": "no-store", Vary: "Accept" },
  });
}

/** `Host` header value without its port, lowercased (`[::1]:3000` → `[::1]`). */
function hostnameOf(header: string | null): string | undefined {
  if (header === null || header === "") {
    return undefined;
  }
  const value = header.toLowerCase();
  if (value.startsWith("[")) {
    const end = value.indexOf("]");
    return end === -1 ? undefined : value.slice(0, end + 1);
  }
  return value.split(":")[0];
}

function forbidden(reason: string): Response {
  return Response.json(
    { jsonrpc: "2.0", error: { code: -32000, message: `Forbidden: ${reason}` }, id: null },
    { status: 403 },
  );
}

/**
 * Largest `/mcp` request body accepted. A JSON-RPC tool call is a few hundred
 * bytes; Bun's own default (128 MiB) would let one request take a large share
 * of the server's 1 GB of RAM. Bun.serve enforces it too (`maxRequestBodySize`).
 */
export const MAX_MCP_BODY_BYTES = 64 * 1024;

/** A 413 when the declared body is larger than `MAX_MCP_BODY_BYTES`, otherwise `undefined`. */
export function guardBodySize(request: Request): Response | undefined {
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (Number.isFinite(declared) && declared <= MAX_MCP_BODY_BYTES) {
    return undefined;
  }
  return Response.json(
    { jsonrpc: "2.0", error: { code: -32000, message: "Request body too large" }, id: null },
    { status: 413 },
  );
}

/**
 * Caps how many `/mcp` requests are handled at once. Each one builds a fresh
 * MCP server and may call the upstream feeds, so a flood of requests would
 * exhaust memory (and the MOT key's quota); past the cap, requests get a 503
 * at once instead of queueing.
 */
export class ConcurrencyLimit {
  private readonly max: number;
  private active = 0;

  constructor(max: number) {
    this.max = max;
  }

  /** Run `handler` if a slot is free, otherwise answer 503 without running it. */
  async run(handler: () => Promise<Response>): Promise<Response> {
    if (this.active >= this.max) {
      return Response.json(
        {
          jsonrpc: "2.0",
          error: { code: -32000, message: "Server busy, retry shortly" },
          id: null,
        },
        { status: 503, headers: { "Retry-After": "1" } },
      );
    }
    this.active++;
    try {
      return await handler();
    } finally {
      this.active--;
    }
  }
}
