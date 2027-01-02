import type { AtrulePlain, CssNodePlain, DeclarationPlain } from "@eslint/css-tree";
import { STEPS, TOKEN_NAMES } from "./design-tokens.ts";
import type { LintNode, LintSource, LintVisitor } from "./rule.types.ts";
import { askedNames, handWritten, lengthKinds } from "./style-values.ts";
import type { LengthKind } from "./style-values.types.ts";
import type {
  CentresProps,
  CheckAtruleProps,
  CheckDeclaredProps,
  Declared,
  OwnKinds,
  ReportPlaceProps,
  SheetNodeProps,
  SheetProps,
  Stylesheet,
} from "./use-tokens.types.ts";

/** Asks about a width or a height, in a condition's brackets. */
const ASKS_SIZE = /\([^()]*\b(?:width|height|inline-size|block-size)\b[^()]*\)/g;

/** True for a stylesheet, and not a script. */
export function isStylesheet(source: LintSource): source is Stylesheet {
  return source.ast.type === "StyleSheet";
}

/** True for a node that ESLint found in a stylesheet: one of css-tree's. */
function isDeclaration(node: LintNode | CssNodePlain): node is DeclarationPlain {
  return node.type === "Declaration";
}

/** True for `@media`, `@container` and the like. */
function isAtrule(node: LintNode | CssNodePlain): node is AtrulePlain {
  return node.type === "Atrule";
}

/** Report a text of the stylesheet, where it stands. */
function reportText({ context, sheet, from, found, advice }: ReportPlaceProps): void {
  context.report({
    loc: {
      start: sheet.getLocFromIndex(from),
      end: sheet.getLocFromIndex(from + found.length),
    },
    messageId: "byHand",
    data: { found: found.replaceAll(/\s+/g, " "), advice },
  });
}

/** True for a line of `@font-face`: it describes a font to the browser, and draws nothing. */
function isOfFontFace({ node, sheet }: SheetNodeProps): boolean {
  const block = sheet.getParent(node);
  const holder = block && sheet.getParent(block);
  return holder !== undefined && isAtrule(holder) && holder.name === "font-face";
}

/**
 * What the custom properties of this file are used for here, through one
 * another too: `--unit` is a type size once a `font-size` asks for it.
 */
function kindsOfNames(all: readonly Declared[]): OwnKinds {
  const kinds = new Map<string, LengthKind[]>();
  const waiting = all.flatMap(({ node, value }) =>
    lengthKinds(node.property)
      // `font` takes three kinds, and a name in it is nearly always the size.
      .filter((kind) => node.property !== "font" || kind === "type")
      .flatMap((kind) => askedNames(value).map((name) => ({ name, kind }))),
  );
  for (let use = waiting.pop(); use; use = waiting.pop()) {
    const { name, kind } = use;
    const known = kinds.get(name) ?? [];
    if (known.includes(kind)) {
      continue;
    }
    kinds.set(name, [...known, kind]);
    for (const { node, value } of all) {
      if (node.property === name) {
        waiting.push(...askedNames(value).map((asked) => ({ name: asked, kind })));
      }
    }
  }
  return kinds;
}

/** True for a margin that centres a small drawing on its place: minus half of its own size. */
function centresItself({ declared: { node }, found, sheet }: CentresProps): boolean {
  const [, half, unit] = /^-([\d.]+)([a-z]+)$/.exec(found) ?? [];
  const block = sheet.getParent(node);
  if (!half || !node.property.startsWith("margin") || block?.type !== "Block") {
    return false;
  }
  const size = `${Number(half) * 2}${unit}`;
  return block.children.some(
    (other) =>
      isDeclaration(other) &&
      /^(?:inline-size|block-size|width|height)$/.test(other.property) &&
      sheet.getText(other.value).trim() === size,
  );
}

/** Check one declaration. */
function checkDeclared({ context, sheet, declared, ownKinds }: CheckDeclaredProps): void {
  const { node, value } = declared;
  const { property } = node;
  const start = node.loc?.start.offset ?? 0;
  if (isOfFontFace({ node, sheet })) {
    return;
  }
  if (TOKEN_NAMES.has(property)) {
    const advice = "It is a token, so only tokens.css says what it is.";
    reportText({ context, sheet, from: start, found: property, advice });
    return;
  }
  const valueStart = node.value.loc?.start.offset ?? 0;
  for (const { found, at, advice } of handWritten({
    property,
    value,
    kinds: ownKinds.get(property),
  })) {
    if (!centresItself({ declared, found, sheet })) {
      // A shadow is refused as a whole, so by the name of its property.
      const from = found === property ? start : valueStart + at;
      reportText({ context, sheet, from, found, advice });
    }
  }
}

/** Check the widths that `@media` and `@container` ask about, and that nobody makes steps of their own. */
function checkAtrule({ context, sheet, atrule }: CheckAtruleProps): void {
  const { name, prelude } = atrule;
  if (!prelude) {
    return;
  }
  const from = prelude.loc?.start.offset ?? 0;
  const condition = sheet.getText(prelude);
  if (name === "custom-media") {
    const advice = "The five steps are in viewports.css: use one of them.";
    reportText({ context, sheet, from, found: condition.trim(), advice });
    return;
  }
  if (name !== "media" && name !== "container") {
    return;
  }
  for (const { 0: found, index } of condition.matchAll(ASKS_SIZE)) {
    const [, width = ""] = /^\(width (?:>=|<) (\d+rem)\)$/.exec(found) ?? [];
    const step = STEPS.get(width);
    if (name === "container" && step) {
      continue;
    }
    const advice =
      name === "container"
        ? `Ask about one of the five steps: ${[...STEPS.keys()].map((size) => `(width >= ${size})`).join(", ")}.`
        : `Name one of the five steps: ${[...STEPS.values()].map((size) => `(--${size})`).join(", ")}.`;
    reportText({ context, sheet, from: from + index, found, advice });
  }
}

/** Check a whole stylesheet, once all of it is known. */
export function checkStylesheet({ context, sheet }: SheetProps): LintVisitor {
  const all: Declared[] = [];
  return {
    Declaration: (node) => {
      if (isDeclaration(node)) {
        all.push({ node, value: sheet.getText(node.value) });
      }
    },
    Atrule: (atrule) => {
      if (isAtrule(atrule)) {
        checkAtrule({ context, sheet, atrule });
      }
    },
    "StyleSheet:exit": () => {
      const ownKinds = kindsOfNames(all);
      for (const declared of all) {
        checkDeclared({ context, sheet, declared, ownKinds });
      }
    },
  };
}
