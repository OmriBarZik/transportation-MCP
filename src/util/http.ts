export const USER_AGENT = "israel-transit-mcp/0.1 (+https://github.com/OmriBarZik/transportation-MCP)";

export interface FetchOptions extends RequestInit {
  timeoutMs?: number;
}

export async function fetchWithTimeout(url: string, opts: FetchOptions = {}): Promise<Response> {
  const { timeoutMs = 20_000, headers, ...rest } = opts;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...rest,
      headers: { "User-Agent": USER_AGENT, ...(headers as Record<string, string> | undefined) },
      signal: controller.signal,
    });
  } catch (err) {
    if ((err as Error).name === "AbortError") {
      throw new Error(`Request timed out after ${timeoutMs}ms: ${redact(url)}`);
    }
    throw new Error(`Request failed: ${redact(url)}: ${(err as Error).message}`);
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchJson<T = unknown>(url: string, opts: FetchOptions = {}): Promise<T> {
  const res = await fetchWithTimeout(url, {
    ...opts,
    headers: { Accept: "application/json", ...(opts.headers as Record<string, string> | undefined) },
  });
  const text = await res.text();
  if (!res.ok) {
    throw new HttpError(res.status, `HTTP ${res.status} from ${redact(url)}: ${text.slice(0, 300)}`, text);
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(`Invalid JSON from ${redact(url)}: ${text.slice(0, 200)}`);
  }
}

export class HttpError extends Error {
  constructor(public status: number, message: string, public body: string) {
    super(message);
  }
}

/** Remove API keys from URLs before they appear in errors/logs. */
export function redact(url: string): string {
  return url.replace(/([?&](?:key|apikey|api_key)=)[^&]+/gi, "$1***");
}
