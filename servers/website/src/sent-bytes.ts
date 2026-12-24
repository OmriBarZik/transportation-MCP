import type { Attributes } from "@transit/metrics";
import { LANGUAGES } from "./interactions.ts";
import type { SentBytesProps, SentRecordProps, SentType } from "./sent-bytes.types.ts";

/** What a response can be. Each is one series (pages: one per language), so the set stays small and fixed. */
export const SENT_TYPES = ["page", "css", "js", "font", "image", "not-found", "other"] as const;

/** The language label of a response that isn't a page in one language. */
const NO_LANGUAGE = "none";

/** The labels of every series there can be, known at startup. */
export const SENT_SERIES: Attributes[] = SENT_TYPES.flatMap((type): Attributes[] =>
  type === "page"
    ? LANGUAGES.map((language) => ({ type, language }))
    : [{ type, language: NO_LANGUAGE }],
);

/** What kind of file a Content-Type is, for the `type` label. */
export function sentTypeOf(contentType: string): SentType {
  const mime = contentType.split(";")[0]?.trim().toLowerCase() ?? "";
  if (mime === "text/html") {
    return "page";
  }
  if (mime === "text/css") {
    return "css";
  }
  if (mime === "text/javascript" || mime === "application/javascript") {
    return "js";
  }
  if (mime.startsWith("font/")) {
    return "font";
  }
  if (mime.startsWith("image/")) {
    return "image";
  }
  return "other";
}

/** The size of a response body in bytes, as it leaves the server (Bun sends it uncompressed). */
export function bodyBytes(body: string | Uint8Array | null): number {
  if (body === null) {
    return 0;
  }
  return typeof body === "string" ? Buffer.byteLength(body) : body.byteLength;
}

/**
 * Adds up the bytes of the response bodies the website sends, by kind of file
 * and, for pages, by language. It is given a kind, a language from a fixed list
 * and a size, nothing about who asked, so it says nothing about a visitor. It
 * counts only what reaches this server: files Cloudflare answers from its cache
 * never do.
 */
export class SentBytes {
  private readonly options: SentBytesProps;

  constructor(options: SentBytesProps) {
    this.options = options;
  }

  /** Add one response's body. A HEAD request has no body, so nothing is added. */
  record({ request, type, language, body }: SentRecordProps): void {
    if (request.method === "HEAD") {
      return;
    }
    const amount = bodyBytes(body);
    if (amount === 0) {
      return;
    }
    this.options.counter.addAmount({
      attributes: { type, language: type === "page" && language ? language : NO_LANGUAGE },
      amount,
    });
  }
}
