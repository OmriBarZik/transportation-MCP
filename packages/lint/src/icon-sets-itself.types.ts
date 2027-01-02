import type { DeclarationPlain } from "@eslint/css-tree";
import type { Stylesheet } from "./use-tokens.types.ts";

export type RuleOfProps = { node: DeclarationPlain; sheet: Stylesheet };
