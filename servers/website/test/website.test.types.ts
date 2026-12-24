import type { Attributes } from "@transit/metrics";

export type ContrastProps = { text: string; background: string };

export type CountProps = { path: string; headers?: Record<string, string> };

export type SentEntry = { attributes: Attributes; amount: number };

export type AtHostProps = { path: string; host: string };
