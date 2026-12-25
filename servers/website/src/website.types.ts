import type { InternalGuard } from "@transit/internal";
import type { Interactions } from "./interactions.ts";
import type { Language } from "./interactions.types.ts";
import type { SentBytes } from "./sent-bytes.ts";

export type WebsiteProps = {
  mcpUrl: string;
  /** The website's public origin, for the sitemap and robots.txt. */
  siteUrl: string;
  interactions: Interactions;
  sent: SentBytes;
  /** Keeps `/internal/*` from the internet (`@transit/internal`). */
  guard: InternalGuard;
};

export type TextFileProps = { request: Request; body: string; type: string };

export type PageProps = { request: Request; path: string };

/** A page's HTML and its language. */
export type RenderedPage = { html: string; language: Language };

export type IconProps = { request: Request; icon: Icon };

/** A file the pages load, with the hash of its content (part of its address). */
export type Asset = { body: string | Uint8Array<ArrayBuffer>; type: string; hash: string };

/** An icon served at a fixed address. */
export type Icon = { body: Uint8Array<ArrayBuffer>; type: string };

export type HtmlResponseProps = { status: number; html: string; edgeCache?: boolean };
