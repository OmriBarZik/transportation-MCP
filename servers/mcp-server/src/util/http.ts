import { errorMessage } from "../errors.ts";
import type { FetchOptions } from "./http.types.ts";

export const USER_AGENT =
  "israel-transit-mcp/0.1 (+https://github.com/OmriBarZik/transportation-MCP)";

/** Error for a non-2xx HTTP response; keeps the body so callers can parse API errors. */
export class HttpError extends Error {
  readonly status: number;
  readonly body: string;

  constructor(status: number, message: string, body: string) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

/** `JSON.parse` typed as `unknown` (the built-in returns `any`). */
export function parseJson(text: string): unknown {
  const parsed: unknown = JSON.parse(text);
  return parsed;
}

/** Remove API keys from URLs before they appear in errors/logs. */
export function redact(url: string): string {
  return url.replace(/([?&](?:key|apikey|api_key)=)[^&]+/gi, "$1***");
}

/**
 * `fetch` with a timeout and our User-Agent. Proxies come from the
 * environment through Node's own `--use-env-proxy` flag.
 */
export async function fetchWithTimeout(url: string, options: FetchOptions = {}): Promise<Response> {
  const { timeoutMs = 20_000, headers, ...rest } = options;
  const requestHeaders = new Headers(headers);
  requestHeaders.set("User-Agent", USER_AGENT);
  try {
    return await fetch(url, {
      ...rest,
      headers: requestHeaders,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError") {
      throw new Error(`Request timed out after ${timeoutMs}ms: ${redact(url)}`, { cause: error });
    }
    throw new Error(`Request failed: ${redact(url)}: ${errorMessage(error)}`, {
      cause: error,
    });
  }
}

/**
 * GET a JSON document; throws `HttpError` on non-2xx and a clear error on bad
 * JSON. Returns `unknown`: callers narrow it with a type guard or parser.
 */
export async function fetchJson(url: string, options: FetchOptions = {}): Promise<unknown> {
  const headers = new Headers(options.headers);
  headers.set("Accept", "application/json");
  const response = await fetchWithTimeout(url, { ...options, headers });
  const text = await response.text();
  if (!response.ok) {
    throw new HttpError(
      response.status,
      `HTTP ${response.status} from ${redact(url)}: ${text.slice(0, 300)}`,
      text,
    );
  }
  try {
    return parseJson(text);
  } catch (error) {
    throw new Error(`Invalid JSON from ${redact(url)}: ${text.slice(0, 200)}`, { cause: error });
  }
}
