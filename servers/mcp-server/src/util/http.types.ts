export type FetchOptions = RequestInit & {
  url: string;
  timeoutMs?: number;
};

export type HttpErrorOptions = { status: number; message: string; body: string };

export type ReadTextLimitedOptions = { response: Response; maxBytes: number; label: string };
