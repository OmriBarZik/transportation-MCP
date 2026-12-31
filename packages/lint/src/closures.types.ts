import type { LintNode, ScopeManager } from "./rule.types.ts";

export type CapturedByProps = { fn: LintNode; scopes: ScopeManager };
