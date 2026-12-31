import type { AtrulePlain, CssNodePlain, DeclarationPlain } from "@eslint/css-tree";
import type { LintContext, LintNode, LintSource, SourcePlace } from "./rule.types.ts";
import type { LengthKind } from "./style-values.types.ts";

/** A stylesheet, as ESLint's own CSS language (`@eslint/css`) gives it. */
export type Stylesheet = LintSource & {
  getParent: (node: CssNodePlain) => CssNodePlain | undefined;
  getLocFromIndex: (index: number) => SourcePlace;
  getText: (node: CssNodePlain) => string;
};

export type SheetProps = { context: LintContext; sheet: Stylesheet };

/** A declaration of a stylesheet, with its value as written. */
export type Declared = { node: DeclarationPlain; value: string };

export type SheetNodeProps = { node: CssNodePlain; sheet: Stylesheet };

/** What the custom properties of one file are used for. */
export type OwnKinds = ReadonlyMap<string, readonly LengthKind[]>;

export type CentresProps = { declared: Declared; found: string; sheet: Stylesheet };

export type CheckDeclaredProps = SheetProps & { declared: Declared; ownKinds: OwnKinds };

export type CheckAtruleProps = SheetProps & { atrule: AtrulePlain };

export type ReportPlaceProps = SheetProps & {
  from: number;
  found: string;
  advice: string;
};

export type CheckStyleProps = { context: LintContext; property: string; value: unknown };

export type CheckAttributeProps = { context: LintContext; name: string; value: unknown };

/** A text in a script, and the node to report. */
export type ScriptText = { node: LintNode; text: string };

export type ReportTextProps = ScriptText & { context: LintContext; property: string };

export type NameOfProps = { key: LintNode | undefined; computed?: boolean };

export type CheckTextProps = ScriptText & { context: LintContext };

export type CheckObjectProps = { context: LintContext; value: LintNode };

export type CheckCallProps = { context: LintContext; call: LintNode };
