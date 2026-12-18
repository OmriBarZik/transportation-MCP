/**
 * MOT SIRI JSON is loosely typed: scalars can be raw values, `{ value }`
 * wrappers or one-item arrays, so the parser walks it as unknown JSON.
 */
export type SiriJson = any; // oxlint-disable-line typescript/no-explicit-any
