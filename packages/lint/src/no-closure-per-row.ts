import { capturedBy, isFunction, nameList } from "./closures.ts";
import type { LintContext, LintNode, LintRule, LintVisitor } from "./rule.types.ts";

const LOOPS = new Set([
  "ForStatement",
  "ForInStatement",
  "ForOfStatement",
  "WhileStatement",
  "DoWhileStatement",
]);

/** Array methods that call the function they are given once per item. */
const PER_ITEM_METHODS = new Set([
  "every",
  "filter",
  "find",
  "findIndex",
  "findLast",
  "findLastIndex",
  "flatMap",
  "forEach",
  "map",
  "reduce",
  "reduceRight",
  "some",
  "sort",
  "toSorted",
]);

/** True for a function made again for every item: in a loop, or in a function an array calls per item. */
function isPerRow(fn: LintNode): boolean {
  let child = fn;
  for (let node = fn.parent; node; node = node.parent) {
    if (
      LOOPS.has(node.type) &&
      (child === node.body || child === node.test || child === node.update)
    ) {
      return true;
    }
    if (isFunction(node)) {
      const call = node.parent;
      return (
        call?.type === "CallExpression" &&
        call.callee !== node &&
        PER_ITEM_METHODS.has(call.callee?.property?.name ?? "")
      );
    }
    child = node;
  }
  return false;
}

/** Refuses a function that captures variables and is made again for every row. */
export const noClosurePerRow: LintRule = {
  meta: {
    type: "suggestion",
    schema: [],
    messages: {
      perRow:
        "This function is made again for every row, to capture {{names}}. Use a plain loop, or a function outside that takes them as props (rule 1 in .claude/rules/performance.md).",
    },
  },
  create(context: LintContext): LintVisitor {
    const scopes = context.sourceCode.scopeManager;
    return {
      ":function": (fn) => {
        const captured = capturedBy({ fn, scopes });
        if (captured.size > 0 && isPerRow(fn)) {
          context.report({ node: fn, messageId: "perRow", data: { names: nameList(captured) } });
        }
      },
    };
  },
};
