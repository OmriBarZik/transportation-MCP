import { timed } from "@transit/metrics";
import { errorMessage } from "../errors.ts";
import { providerRests } from "./rest.ts";
import { upstreamRecorder } from "./upstream.ts";
import type { FetchWithTimeoutProps, HttpErrorProps, ReadTextLimitedProps } from "./http.types.ts";

export const USER_AGENT =
  "israel-transit-mcp/0.1 (+https://github.com/OmriBarZik/transportation-MCP)";

/** Error for a non-2xx HTTP response; keeps the body so callers can parse API errors. */
export class HttpError extends Error {
  readonly status: number;
  readonly body: string;

  constructor({ status, message, body }: HttpErrorProps) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

/**
 * Largest JSON response read from an upstream feed. The real ones are well
 * under 1 MiB; the cap stops a broken or hostile upstream from filling memory.
 */
export const MAX_JSON_RESPONSE_BYTES = 16 * 1024 * 1024;

/**
 * Read a response body as text, failing once it passes `maxBytes` (checked
 * against Content-Length first, then while streaming, since it may be absent
 * or wrong).
 */
export async function readTextLimited({
  response,
  maxBytes,
  label,
}: ReadTextLimitedProps): Promise<string> {
  const tooLarge = (): Error =>
    new Error(`Response from ${label} is larger than ${maxBytes} bytes`);
  if (Number(response.headers.get("content-length") ?? 0) > maxBytes) {
    await response.body?.cancel();
    throw tooLarge();
  }
  if (!response.body) {
    return "";
  }
  const body: ReadableStream<Uint8Array> = response.body;
  const chunks: Uint8Array[] = [];
  let total = 0;
  // Leaving the loop early (the throw) cancels the stream.
  for await (const chunk of body) {
    total += chunk.byteLength;
    if (total > maxBytes) {
      throw tooLarge();
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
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
 * `fetch` with a timeout and our User-Agent, counted under `upstream` (calls,
 * result, time to the answer's headers). A service that refused us or keeps
 * failing rests a while (`ProviderRests`): calls to it then throw
 * `ProviderRestingError` at once, unsent, and are counted as `resting`.
 * Proxies come from the environment through Node's own `--use-env-proxy` flag.
 */
export async function fetchWithTimeout({
  url,
  timeoutMs = 20_000,
  headers,
  upstream,
  ...rest
}: FetchWithTimeoutProps): Promise<Response> {
  const requestHeaders = new Headers(headers);
  requestHeaders.set("User-Agent", USER_AGENT);
  const rests = providerRests();
  try {
    rests.check(upstream.service);
  } catch (resting) {
    upstreamRecorder().record({ ...upstream, outcome: "resting", status: "none", seconds: 0 });
    throw resting;
  }
  let response: Response;
  try {
    response = await timed({
      recorder: upstreamRecorder(),
      target: upstream,
      run: async () =>
        await fetch(url, {
          ...rest,
          headers: requestHeaders,
          signal: AbortSignal.timeout(timeoutMs),
        }),
      statusOf: (answer) => answer.status,
    });
  } catch (error) {
    rests.observe({ service: upstream.service });
    if (error instanceof Error && error.name === "TimeoutError") {
      throw new Error(`Request timed out after ${timeoutMs}ms: ${redact(url)}`, { cause: error });
    }
    throw new Error(`Request failed: ${redact(url)}: ${errorMessage(error)}`, {
      cause: error,
    });
  }
  rests.observe({
    service: upstream.service,
    status: response.status,
    retryAfter: response.headers.get("retry-after"),
  });
  return response;
}

/**
 * GET a JSON document; throws `HttpError` on non-2xx and a clear error on bad
 * JSON. Returns `unknown`: callers narrow it with a type guard or parser.
 */
export async function fetchJson({
  url,
  headers,
  ...rest
}: FetchWithTimeoutProps): Promise<unknown> {
  const requestHeaders = new Headers(headers);
  requestHeaders.set("Accept", "application/json");
  const response = await fetchWithTimeout({ url, ...rest, headers: requestHeaders });
  const text = await readTextLimited({
    response,
    maxBytes: MAX_JSON_RESPONSE_BYTES,
    label: redact(url),
  });
  if (!response.ok) {
    throw new HttpError({
      status: response.status,
      message: `HTTP ${response.status} from ${redact(url)}: ${text.slice(0, 300)}`,
      body: text,
    });
  }
  try {
    return parseJson(text);
  } catch (error) {
    throw new Error(`Invalid JSON from ${redact(url)}: ${text.slice(0, 200)}`, { cause: error });
  }
}
