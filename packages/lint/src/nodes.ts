import type { LintNode } from "./rule.types.ts";

/** True for a node of the syntax tree. */
export function isNode(value: unknown): value is LintNode {
  return typeof value === "object" && value !== null && "type" in value;
}
