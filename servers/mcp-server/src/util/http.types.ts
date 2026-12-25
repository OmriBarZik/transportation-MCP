import type { UpstreamTarget } from "@transit/metrics";

export type FetchWithTimeoutProps = RequestInit & {
  url: string;
  timeoutMs?: number;
  /** The service and endpoint template the call is counted under (fixed names, never the URL). */
  upstream: UpstreamTarget;
};

export type HttpErrorProps = { status: number; message: string; body: string };

export type ReadTextLimitedProps = { response: Response; maxBytes: number; label: string };
