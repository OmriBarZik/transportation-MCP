/**
 * MOT SIRI JSON is loosely typed: scalars can be raw values, `{ value }`
 * wrappers or one-item arrays, so the parser walks it as unknown JSON and
 * narrows every step (see `at`, `scalar` and `list` in siri.ts).
 */
export type SiriJson = unknown;

/** A JSON object node. */
export type SiriObject = Record<string, unknown>;

export type ToStopVisitProps = { stopCode: string; monitoredVisit: SiriJson };

export type ParseSiriStopMonitoringProps = { stopCode: string; body: SiriJson };

export type MotSiriProviderProps = { url: string; key: string };

export type AtProps = {
  node: SiriJson;
  /** Object keys to follow, outermost first. */
  path: string[];
};
