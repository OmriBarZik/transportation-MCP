import type { Counter } from "@transit/metrics";
import type { Language } from "./interactions.types.ts";
import type { SENT_TYPES } from "./sent-bytes.ts";

/** The `type` label of the bytes sent: what kind of file a response was. */
export type SentType = (typeof SENT_TYPES)[number];

export type SentBytesProps = { counter: Counter };

export type SentRecordProps = {
  request: Request;
  type: SentType;
  /** Only for a page; every other response is counted without a language. */
  language?: Language;
  body: string | Uint8Array | null;
};
