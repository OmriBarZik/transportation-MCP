/** What `guardRequest` lets through. */
export type RequestAllowlist = {
  /** Hostnames (without port) the server answers to; empty allows any. */
  allowedHosts: readonly string[];
  /** Exact `Origin` values allowed (e.g. `https://inspector.example`); empty allows none. */
  allowedOrigins: readonly string[];
};

/** A request and what it is checked against. */
export type GuardRequestProps = { request: Request; allowed: RequestAllowlist };
