import type { Attributes } from "@transit/metrics";
import type { InteractionsProps, RecordProps } from "./interactions.types.ts";

export const LANGUAGES = ["he", "en"] as const;
export const APPS = [
  "claude",
  "chatgpt",
  "grok",
  "grok-bot",
  "muse",
  "claude-code",
  "grok-build",
  "vscode",
] as const;
export const LINKS = [
  "github",
  "issues",
  "claude-connectors",
  "chatgpt-plugins",
  "grok-connectors",
  "muse",
] as const;

const DEFAULT_PER_MINUTE = 600;
const MINUTE_MS = 60_000;

/** Every action and the items it can be about. Nothing outside this list is ever counted. */
const ACTIONS: Record<string, readonly string[]> = {
  /** The page was opened. */
  view: ["page"],
  /** "How to add it" was pressed. */
  start: ["add"],
  /** An app's steps were brought into view. */
  app: APPS,
  /** An app's address, message, command or settings were copied. */
  copy: APPS,
  /** A link was followed. */
  link: LINKS,
};

/** The labels of every series there can be: a small fixed set, known at startup. */
export const INTERACTION_SERIES: Attributes[] = LANGUAGES.flatMap((language) =>
  Object.entries(ACTIONS).flatMap(([action, items]) =>
    items.map((item) => ({ language, action, item })),
  ),
);

/**
 * Counts what visitors do on the page, as totals only. It is given three words
 * from a fixed list and nothing about who sent them, so there is nothing about
 * a person to store, log or send. The limit is for all visitors together:
 * a limit per visitor would need something to recognise them by.
 */
export class Interactions {
  private readonly options: InteractionsProps;
  private readonly allowed = new Map(
    INTERACTION_SERIES.map((series) => [Object.values(series).join("/"), series]),
  );
  private windowStart = 0;
  private windowCount = 0;

  constructor(options: InteractionsProps) {
    this.options = options;
  }

  /** Count one. False when it isn't in the fixed set. */
  record({ language, action, item }: RecordProps): boolean {
    const series = this.allowed.get(`${language}/${action}/${item}`);
    if (!series) {
      return false;
    }
    if (this.withinLimit()) {
      this.options.counter.add(series);
    }
    return true;
  }

  /** Whether this minute still has room. */
  private withinLimit(): boolean {
    const { perMinute = DEFAULT_PER_MINUTE, now = Date.now } = this.options;
    const time = now();
    if (time - this.windowStart >= MINUTE_MS) {
      this.windowStart = time;
      this.windowCount = 0;
    }
    this.windowCount++;
    return this.windowCount <= perMinute;
  }
}
