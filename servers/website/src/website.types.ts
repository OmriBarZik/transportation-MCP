import type { Interactions } from "./interactions.ts";

export type WebsiteProps = { mcpUrl: string; interactions: Interactions };

/** A file the pages load, with the hash of its content (part of its address). */
export type Asset = { body: string | Uint8Array<ArrayBuffer>; type: string; hash: string };

/** An icon served at a fixed address. */
export type Icon = { body: Uint8Array<ArrayBuffer>; type: string };

export type HtmlResponseProps = { status: number; html: string };
