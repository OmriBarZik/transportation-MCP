/**
 * MOT SIRI JSON is loosely typed: scalars can be raw values, `{ value }`
 * wrappers or one-item arrays, so the parser walks it as unknown JSON and
 * narrows every step (see `at`, `scalar` and `list` in siri.ts).
 */
export type SiriJson = unknown;

/** A JSON object node. */
export type SiriObject = Record<string, unknown>;

export type ToStopVisitOptions = { stopCode: string; monitoredVisit: SiriJson };

export type ParseSiriStopMonitoringOptions = { stopCode: string; body: SiriJson };

export type MotSiriProviderOptions = { url: string; key: string };

export type AtOptions = {
  node: SiriJson;
  /** Object keys to follow, outermost first. */
  path: string[];
};
