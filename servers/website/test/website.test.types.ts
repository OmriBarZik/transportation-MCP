import type { Attributes } from "@transit/metrics";

export type ContrastProps = { text: string; background: string };

export type CountProps = { path: string; headers?: Record<string, string> };

export type SentEntry = { attributes: Attributes; amount: number };

export type ElementsProps = { page: string; selector: string };

/** An element of a page, as a test looks at it. */
export type FoundElement = { attributes: Record<string, string>; text: string };
