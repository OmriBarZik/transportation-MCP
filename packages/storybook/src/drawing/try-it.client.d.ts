import type { Look } from "./drawing.types.ts";

/** The types of try-it.client.js. */
export function drawBlank(props: {
  name: string;
  looks: readonly { look: Look; words: Readonly<Record<string, string>>; data: unknown }[];
}): Element;
