import type { CapturedByProps } from "./closures.types.ts";
import type { LintNode, LintScope, LintVariable } from "./rule.types.ts";

/** True for a function that runs (and not a type, or a declaration without a body). */
export function isFunction(node: LintNode): boolean {
  return (
    node.type === "FunctionDeclaration" ||
    node.type === "FunctionExpression" ||
    node.type === "ArrowFunctionExpression"
  );
}

/** True for a variable that lives as long as the file: module level, an import or a global. */
export function isTopLevel(scope: LintScope): boolean {
  return scope.type === "module" || scope.type === "global";
}

/** The variables of the functions around it that a function reads or writes itself. */
export function capturedBy({ fn, scopes }: CapturedByProps): Set<LintVariable> {
  const captured = new Set<LintVariable>();
  for (const { resolved, isValueReference } of scopes.acquire(fn)?.through ?? []) {
    if (resolved && isValueReference !== false && !isTopLevel(resolved.scope)) {
      captured.add(resolved);
    }
  }
  return captured;
}

/** Names for a message: `first`, `second`. */
export function nameList(variables: Iterable<LintVariable>): string {
  return [...variables].map((variable) => `\`${variable.name}\``).join(", ");
}
