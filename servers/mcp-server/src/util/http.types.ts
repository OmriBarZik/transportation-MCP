export type FetchWithTimeoutProps = RequestInit & {
  url: string;
  timeoutMs?: number;
};

export type HttpErrorProps = { status: number; message: string; body: string };

export type ReadTextLimitedProps = { response: Response; maxBytes: number; label: string };
