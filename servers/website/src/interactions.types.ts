import type { Counter } from "@transit/metrics";
import type { APPS, LANGUAGES, LINKS } from "./interactions.ts";

export type Language = (typeof LANGUAGES)[number];

/** An app the page explains how to add the server to. */
export type App = (typeof APPS)[number];

/** A link whose use is counted. */
export type CountedLink = (typeof LINKS)[number];

/** What a page may report: parts of the path `/count/<language>/<action>/<item>`. */
export type RecordProps = { language: string; action: string; item: string };

export type InteractionsProps = {
  counter: Counter;
  /** Most counts accepted per minute, from everyone together. */
  perMinute?: number;
  now?: () => number;
};
