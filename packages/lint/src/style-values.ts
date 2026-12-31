import type { CssNodePlain } from "@eslint/css-tree";
import { lexer, parse, toPlainObject } from "@eslint/css-tree";
import { colourTokens, nearestTokens, toPixels } from "./design-tokens.ts";
import type {
  Finding,
  HandWrittenProps,
  LengthAdviceProps,
  LengthKind,
  NearestAdviceProps,
  Part,
  PartProps,
  PartsOfProps,
} from "./style-values.types.ts";

/** Which properties take which kind of length. A length in any other one, such as a width, has no token. */
const LENGTHS: readonly (readonly [LengthKind, RegExp])[] = [
  ["space", /^(?:(?:grid-)?(?:(?:row|column)-)?gap|(?:scroll-)?(?:margin|padding)(?:-.+)?)$/],
  ["type", /^font(?:-size)?$/],
  ["corner", /^border-(?:.+-)?radius$/],
  ["edge", /^border(?:-(?:top|right|bottom|left|block|inline)(?:-(?:start|end))?)?(?:-width)?$/],
];

/** What each kind is called in a message. */
const KIND_NAMES: Readonly<Record<LengthKind, string>> = {
  space: "spacing step",
  type: "type size",
  corner: "corner",
  edge: "edge",
};

/** Words that are a size of their own. `smaller` and `larger` are not: they follow the text around them. */
const SIZE_WORDS: Readonly<Partial<Record<LengthKind, RegExp>>> = {
  type: /^(?:(?:x{1,3}-)?(?:small|large)|medium)$/,
  edge: /^(?:thin|medium|thick)$/,
};

/** Words in `font` and `font-family` that name no font. */
const NOT_A_FONT =
  /^(?:inherit|initial|unset|revert|revert-layer|normal|italic|oblique|bold|bolder|lighter|small-caps|smaller|larger|(?:x{1,3}-)?(?:small|large)|medium|(?:(?:ultra|extra|semi)-)?(?:condensed|expanded))$/;

/** Functions that make a colour from numbers. `color-mix` and `light-dark` take colours, and those are read on their own. */
const COLOUR_FUNCTIONS = /^(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|device-cmyk)$/;

/** Properties where a word such as `red` is a colour, and not the name of something. */
const TAKES_COLOUR =
  /^--|color|shadow|^(?:background|border|outline|text-decoration|column-rule|text-emphasis|fill|stroke|filter)/;

/** A mask only hides: its black is no colour. */
const MASK = /^(?:-webkit-)?mask/;

const SHADOW = /^(?:box|text)-shadow$/;
const NO_SHADOW = /^(?:none|inherit|initial|unset|revert|revert-layer)$/;
const SHADOW_ADVICE = "The look is a flat printed card, without shadows.";

/** What the lengths of a property are for. */
export function lengthKinds(property: string): LengthKind[] {
  return LENGTHS.filter(([, properties]) => properties.test(property)).map(([kind]) => kind);
}

/** Read a value. One that isn't CSS has no nodes. */
function parseValue(value: string): CssNodePlain[] {
  const node = toPlainObject(
    parse(value, { context: "value", positions: true, onParseError: () => undefined }),
  );
  return node.type === "Value" ? node.children : [];
}

/** Every part of a value, in the order it is written, with what stands in its functions. */
function partsOf({ nodes, value, from, afterSlash }: PartsOfProps): Part[] {
  const parts: Part[] = [];
  let slashed = afterSlash;
  for (const node of nodes) {
    const at = from + (node.loc?.start.offset ?? 0);
    const text = value.slice(at, from + (node.loc?.end.offset ?? 0));
    parts.push({ node, text, at, afterSlash: slashed });
    if (node.type === "Raw") {
      // What a `var()` falls back to, which css-tree leaves as text.
      const inside = parseValue(node.value);
      parts.push(...partsOf({ nodes: inside, value, from: at, afterSlash: slashed }));
    } else if (node.type === "Function" || node.type === "Parentheses") {
      parts.push(...partsOf({ nodes: node.children, value, from, afterSlash: slashed }));
    }
    slashed = afterSlash || (node.type === "Operator" && node.value === "/");
  }
  return parts;
}

/** The hex colour a part is, when it is a colour of its own: also of `red`. */
function ownColour({ part, property }: PartProps): string | undefined {
  const { node, text } = part;
  if (MASK.test(property)) {
    return undefined;
  }
  if (node.type === "Hash") {
    return text;
  }
  if (node.type === "Function") {
    return COLOUR_FUNCTIONS.test(node.name.toLowerCase()) ? text : undefined;
  }
  const isName =
    node.type === "Identifier" &&
    TAKES_COLOUR.test(property) &&
    lexer.matchType("named-color", node.name).error === null;
  return isName ? text : undefined;
}

/** What to write instead of a colour. */
function colourAdvice(colour: string): string {
  const named = { black: "#000000", white: "#ffffff" }[colour.toLowerCase()] ?? colour;
  const tokens = colourTokens(named);
  if (tokens.length === 0) {
    return "No token has this colour: take one that does the same job from tokens.css.";
  }
  const names = tokens.map(({ name }) => `var(${name})`).join(" or ");
  return tokens.some(({ colours }) => colours.length > 1)
    ? `Use ${names}, which is this colour in one of the two themes.`
    : `Use ${names}.`;
}

/** What to write instead of a length, when its size is written by hand. */
function lengthAdvice({ part, kinds }: LengthAdviceProps): string | undefined {
  const { node, afterSlash } = part;
  if (node.type === "Function" && node.name === "drop-shadow") {
    return SHADOW_ADVICE;
  }
  if (afterSlash) {
    return undefined;
  }
  for (const kind of kinds) {
    if (node.type === "Identifier" && SIZE_WORDS[kind]?.test(node.name)) {
      return `Use a ${KIND_NAMES[kind]} from tokens.css.`;
    }
    if (node.type === "Dimension") {
      const pixels = toPixels({ value: Number(node.value), unit: node.unit });
      if (pixels) {
        return nearestAdvice({ kind, pixels });
      }
    }
  }
  return undefined;
}

/** Names the token that is as long, or says which ones come closest. */
function nearestAdvice({ kind, pixels }: NearestAdviceProps): string {
  const tokens = nearestTokens({ kind, pixels });
  const sizes = tokens.map((token) => `var(${token.name}), ${token.pixels}px`).join(", or ");
  if (tokens.some((token) => token.pixels === Math.abs(pixels))) {
    const [{ name } = { name: "" }] = tokens;
    return pixels < 0 ? `Use calc(-1 * var(${name})).` : `Use var(${name}).`;
  }
  return `No ${KIND_NAMES[kind]} is ${Math.abs(pixels)}px. The nearest: ${sizes}.`;
}

/** What to write instead of a font's name. */
function fontAdvice({ part: { node }, property }: PartProps): string | undefined {
  const isFont =
    (property === "font" || property === "font-family") &&
    (node.type === "String" || (node.type === "Identifier" && !node.name.startsWith("--"))) &&
    !(node.type === "Identifier" && NOT_A_FONT.test(node.name));
  return isFont ? "Use var(--body), or var(--display) for a headline without a number." : undefined;
}

/** Every value in one property that a token should give, with what to write instead. */
export function handWritten({ property, value, kinds }: HandWrittenProps): Finding[] {
  const name = property.toLowerCase();
  if (SHADOW.test(name) && !NO_SHADOW.test(value.trim())) {
    return [{ found: name, at: 0, advice: SHADOW_ADVICE }];
  }
  const parts = partsOf({ nodes: parseValue(value), value, from: 0, afterSlash: false });
  const findings: Finding[] = [];
  for (const part of parts) {
    const colour = ownColour({ part, property: name });
    const advice = colour
      ? colourAdvice(colour)
      : (lengthAdvice({ part, kinds: kinds ?? lengthKinds(name) }) ??
        fontAdvice({ part, property: name }));
    if (advice) {
      findings.push({ found: part.text, at: part.at, advice });
    }
  }
  return findings;
}

/** The names of the custom properties a value asks for. */
export function askedNames(value: string): string[] {
  return [...value.matchAll(/var\(\s*(--[\w-]+)/g)].map(([, name = ""]) => name);
}
