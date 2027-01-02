import type { CssNodePlain } from "@eslint/css-tree";
import type { TokenKind } from "./design-tokens.types.ts";

/** What a length or a number can be for. */
export type LengthKind = Exclude<TokenKind, "colour">;

/** A value written by hand: the text, where it starts in the value, and what to do instead. */
export type Finding = { found: string; at: number; advice: string };

export type HandWrittenProps = {
  property: string;
  value: string;
  /** What the lengths in it are for, when the property's name doesn't say: `--unit`, used as a type size. */
  kinds?: readonly LengthKind[];
};

/** One part of a value: a number, a name, a colour or a function, and where it starts in the value. */
export type Part = {
  node: CssNodePlain;
  text: string;
  at: number;
  /** True after the slash in `font`, where the height of a line stands. */
  afterSlash: boolean;
  /** The function it stands in, such as `calc`. Nothing for what a `var()` falls back to. */
  inside?: string;
};

export type PartsOfProps = {
  nodes: readonly CssNodePlain[];
  value: string;
  /** Where the text that the nodes were read from starts in the value. */
  from: number;
  afterSlash: boolean;
  inside?: string;
};

export type PartProps = { part: Part; property: string };

export type TapAdviceProps = { part: Part };

export type LengthAdviceProps = PartProps & { kinds: readonly LengthKind[] };

export type KindAdviceProps = PartProps & { kind: LengthKind };

export type NearestAdviceProps = { kind: LengthKind; pixels: number };
