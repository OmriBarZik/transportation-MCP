import type { LintNode, LintVariable, ScopeManager } from "./rule.types.ts";

export type UsedByProps = { fns: LintNode[]; scopes: ScopeManager };

export type FunctionOfProps = { node: LintNode | undefined; scopes: ScopeManager };

export type HiddenCapturesProps = {
  fns: LintNode[];
  captured: ReadonlySet<LintVariable>;
  scopes: ScopeManager;
};
