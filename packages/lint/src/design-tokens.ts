import TOKENS_SHEET from "@transit/brand/tokens/tokens.css" with { type: "text" };
import VIEWPORTS_SHEET from "@transit/brand/tokens/viewports.css" with { type: "text" };
import type { LengthProps, NearestProps, Token, TokenKind } from "./design-tokens.types.ts";

/** The normal text size, which `rem` counts from. */
const REM = 16;

/** Units with a size of their own, in pixels. The others (`em`, `%`, `vw`, `fr`) follow what is around them. */
const PIXELS: Readonly<Record<string, number>> = {
  px: 1,
  rem: REM,
  pt: 96 / 72,
  pc: 16,
  in: 96,
  cm: 96 / 2.54,
  mm: 96 / 25.4,
  q: 96 / 101.6,
};

/** A length in pixels, at the normal text size. Nothing for a unit that follows what is around it. */
export function toPixels({ value, unit }: LengthProps): number | undefined {
  const size = PIXELS[unit.toLowerCase()];
  return size === undefined ? undefined : value * size;
}

/** How the names of the tokens start that are no colour and no font. */
const KINDS: readonly TokenKind[] = ["space", "type", "corner", "edge", "line", "weight", "tap"];

/** What a token is for, by its name. Nothing for a colour or a font. */
function kindOf(name: string): TokenKind | undefined {
  return KINDS.find((kind) => name === `--${kind}` || name.startsWith(`--${kind}-`));
}

/** Read one line of `tokens.css`. */
function readToken([, name = "", value = ""]: RegExpMatchArray): Token[] {
  const colours = [...value.matchAll(/#[\da-f]+/gi)].map(([colour]) => longHex(colour));
  const kind = colours.length > 0 ? "colour" : kindOf(name);
  if (!kind) {
    return [];
  }
  const [, size, unit = ""] = /^([\d.]+)([a-z]+)$/.exec(value) ?? [];
  return [{ name, kind, value, colours, pixels: toPixels({ value: Number(size), unit }) }];
}

/** A colour the way `tokens.css` writes it: `#fff` is `#ffffff`. */
export function longHex(colour: string): string {
  const digits = colour.slice(1).toLowerCase();
  return `#${digits.length < 6 ? digits.replaceAll(/./g, "$&$&") : digits}`;
}

/** Every token's name and value, as they are written. Later ones, such as those for more contrast, only change them. */
const LINES = [...TOKENS_SHEET.matchAll(/^ +(--[a-z\d-]+): ([^;]+);/gm)];

/** The name of every token, fonts too. */
export const TOKEN_NAMES: ReadonlySet<string> = new Set(LINES.map(([, name = ""]) => name));

const TOKENS = LINES.flatMap(readToken);

/** The widths where a layout may change, as `viewports.css` writes them: `sm` and `36rem`. */
export const STEPS: ReadonlyMap<string, string> = new Map(
  [...VIEWPORTS_SHEET.matchAll(/--(\w+) \(width >= (\d+rem)\)/g)].map(
    ([, name = "", width = ""]) => [width, name],
  ),
);

/** Every token of one kind, in the order of `tokens.css`. */
export function tokensOf(kind: TokenKind): Token[] {
  return TOKENS.filter((token) => token.kind === kind);
}

/** The tokens to use for a length: the one that is just as long, or else the ones around it. */
export function nearestTokens({ kind, pixels }: NearestProps): Token[] {
  const tokens = tokensOf(kind)
    .filter((token) => token.pixels !== undefined)
    .toSorted((first, second) => (first.pixels ?? 0) - (second.pixels ?? 0));
  const size = Math.abs(pixels);
  const same = tokens.filter((token) => token.pixels === size);
  if (same.length > 0) {
    return same;
  }
  const below = tokens.findLast((token) => (token.pixels ?? 0) < size);
  const above = tokens.find((token) => (token.pixels ?? 0) > size);
  return [below, above].filter((token) => token !== undefined);
}

/** The tokens that hold a colour: those that are only it, or else those that are it in one theme. */
export function colourTokens(colour: string): Token[] {
  const holding = TOKENS.filter((token) => token.colours.includes(longHex(colour)));
  const only = holding.filter((token) => token.colours.length === 1);
  return only.length > 0 ? only : holding;
}
