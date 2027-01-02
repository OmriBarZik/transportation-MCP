import type { CssNodePlain } from "@eslint/css-tree";
import { lexer, parse, toPlainObject } from "@eslint/css-tree";
import { colourTokens, nearestTokens, tokensOf, toPixels } from "./design-tokens.ts";
import type {
  Finding,
  HandWrittenProps,
  KindAdviceProps,
  LengthAdviceProps,
  LengthKind,
  NearestAdviceProps,
  Part,
  PartProps,
  PartsOfProps,
  TapAdviceProps,
} from "./style-values.types.ts";

/** Which properties take which kind of length or number. One in any other property has no token. */
const LENGTHS: readonly (readonly [LengthKind, RegExp])[] = [
  ["space", /^(?:(?:grid-)?(?:(?:row|column)-)?gap|(?:scroll-)?(?:margin|padding)(?:-.+)?)$/],
  ["type", /^font(?:-size)?$/],
  ["corner", /^border-(?:.+-)?radius$/],
  ["edge", /^border(?:-(?:top|right|bottom|left|block|inline)(?:-(?:start|end))?)?(?:-width)?$/],
  ["line", /^(?:font|line-height)$/],
  ["weight", /^font(?:-weight)?$/],
  ["tap", /^(?:min-|max-)?(?:(?:block|inline)-size|width|height)$/],
];

/** What each kind is called in a message. */
const KIND_NAMES: Readonly<Record<LengthKind, string>> = {
  space: "spacing step",
  type: "type size",
  corner: "corner",
  edge: "edge",
  line: "line height",
  weight: "weight",
  tap: "button height",
};

/** Words that are a size of their own. `smaller` and `larger` are not: they follow the text around them. */
const SIZE_WORDS: Readonly<Partial<Record<LengthKind, RegExp>>> = {
  type: /^(?:(?:x{1,3}-)?(?:small|large)|medium)$/,
  edge: /^(?:thin|medium|thick)$/,
};

/** Words that are a weight, and what they mean to our fonts. `normal` in `font` can mean other things. */
const WEIGHT_WORDS: Readonly<Record<string, string>> = { normal: "400", bold: "700" };
const WEIGHT_STEPS = /^(?:bolder|lighter)$/;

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
function partsOf({ nodes, value, from, afterSlash, inside }: PartsOfProps): Part[] {
  const parts: Part[] = [];
  let slashed = afterSlash;
  for (const node of nodes) {
    const at = from + (node.loc?.start.offset ?? 0);
    const text = value.slice(at, from + (node.loc?.end.offset ?? 0));
    parts.push({ node, text, at, afterSlash: slashed, inside });
    if (node.type === "Raw") {
      // What a `var()` falls back to, which css-tree leaves as text.
      const fallback = parseValue(node.value);
      parts.push(...partsOf({ nodes: fallback, value, from: at, afterSlash: slashed }));
    } else if (node.type === "Function" || node.type === "Parentheses") {
      const holder = node.type === "Function" ? node.name : inside;
      const { children } = node;
      parts.push(...partsOf({ nodes: children, value, from, afterSlash: slashed, inside: holder }));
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

/** What to write instead of the height of a line: in `line-height`, or after the slash in `font`. */
function lineAdvice({
  part: { node, afterSlash, inside },
  property,
}: PartProps): string | undefined {
  const isByHand =
    node.type === "Dimension" ||
    node.type === "Percentage" ||
    // In `calc()` a plain number only makes a token larger or smaller.
    (node.type === "Number" && inside === undefined) ||
    (node.type === "Identifier" && node.name === "normal");
  if (!isByHand || (property === "font" && !afterSlash)) {
    return undefined;
  }
  const names = tokensOf("line").map(({ name }) => `var(${name})`);
  return property === "font"
    ? `Use a line height from tokens.css: ${names.join(", ")}.`
    : `Leave it out, so that it is the page's, or use one from tokens.css: ${names.join(", ")}.`;
}

/** What to write instead of a weight: in `font-weight`, or before the size in `font`. */
function weightAdvice({ part, property }: PartProps): string | undefined {
  const { node, afterSlash, inside } = part;
  if (afterSlash || inside !== undefined) {
    return undefined;
  }
  let weight: string | undefined;
  if (node.type === "Number") {
    weight = node.value;
  } else if (node.type === "Identifier") {
    const isPlain = node.name === "normal" && property === "font";
    const isStep = WEIGHT_STEPS.test(node.name);
    weight = isPlain ? undefined : (WEIGHT_WORDS[node.name] ?? (isStep ? node.name : undefined));
  }
  if (weight === undefined) {
    return undefined;
  }
  const tokens = tokensOf("weight");
  const same = tokens.find(({ value }) => value === weight);
  const names = tokens.map(({ name }) => `var(${name})`).join(" or ");
  return same ? `Use var(${same.name}).` : `Our fonts are loaded in two weights: ${names}.`;
}

/** What to write instead of the height of a button. Any other height or width has no token. */
function tapAdvice({ part: { node } }: TapAdviceProps): string | undefined {
  if (node.type !== "Dimension") {
    return undefined;
  }
  const pixels = toPixels({ value: Number(node.value), unit: node.unit });
  const same = tokensOf("tap").find((token) => token.pixels === pixels);
  return same && `Use var(${same.name}), the least height of what a finger presses.`;
}

/** What to write instead of a length or a number, when it is for this and written by hand. */
function adviceFor({ part, property, kind }: KindAdviceProps): string | undefined {
  const { node, afterSlash } = part;
  switch (kind) {
    case "line":
      return lineAdvice({ part, property });
    case "weight":
      return weightAdvice({ part, property });
    case "tap":
      return tapAdvice({ part });
    default:
  }
  if (afterSlash) {
    return undefined;
  }
  if (node.type === "Identifier" && SIZE_WORDS[kind]?.test(node.name)) {
    return `Use a ${KIND_NAMES[kind]} from tokens.css.`;
  }
  if (node.type !== "Dimension") {
    return undefined;
  }
  const pixels = toPixels({ value: Number(node.value), unit: node.unit });
  return pixels ? nearestAdvice({ kind, pixels }) : undefined;
}

/** What to write instead of a part of a value, going by all that it can be for. */
function lengthAdvice({ part, property, kinds }: LengthAdviceProps): string | undefined {
  const { node } = part;
  if (node.type === "Function" && node.name === "drop-shadow") {
    return SHADOW_ADVICE;
  }
  for (const kind of kinds) {
    const advice = adviceFor({ part, property, kind });
    if (advice) {
      return advice;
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
      : (lengthAdvice({ part, property: name, kinds: kinds ?? lengthKinds(name) }) ??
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
