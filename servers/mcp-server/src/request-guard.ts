/**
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
export type RequestGuardOptions = {
  /** Hostnames (without port) the server answers to; empty allows any. */
  allowedHosts: readonly string[];
  /** Exact `Origin` values allowed (e.g. `https://inspector.example`); empty allows none. */
  allowedOrigins: readonly string[];
};

/** A 403 response when the request must be refused, otherwise `undefined`. */
export function guardRequest(request: Request, options: RequestGuardOptions): Response | undefined {
  const origin = request.headers.get("origin");
  if (origin !== null && !options.allowedOrigins.includes(origin.toLowerCase())) {
    return forbidden(`origin not allowed: ${origin}`);
  }
  if (options.allowedHosts.length > 0) {
    const host = hostnameOf(request.headers.get("host"));
    if (host === undefined || !options.allowedHosts.includes(host)) {
      return forbidden(`host not allowed: ${request.headers.get("host") ?? "(none)"}`);
    }
  }
  return undefined;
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
