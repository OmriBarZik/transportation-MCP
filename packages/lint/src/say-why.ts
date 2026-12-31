import type { LintContext, LintRule, LintVisitor } from "./rule.types.ts";

/** A comment that turns off one of our rules, or every rule. */
const TURNS_OFF = /^\s*eslint(?:-disable(?:-next-line|-line)?)?(?:\s+(?:$|--|.*\btransit\/)|$)/s;

/** Refuses an exception to one of our rules that doesn't say why. */
export const sayWhy: LintRule = {
  meta: {
    type: "suggestion",
    schema: [],
    messages: {
      why: "Say why this is an exception: `{{comment}} -- the reason`.",
    },
  },
  create(context: LintContext): LintVisitor {
    const { sourceCode } = context;
    const check = (): void => {
      for (const { value, loc } of sourceCode.comments ?? sourceCode.getAllComments?.() ?? []) {
        if (TURNS_OFF.test(value) && !/\s--\s+\S/.test(value)) {
          context.report({ loc, messageId: "why", data: { comment: value.trim() } });
        }
      }
    };
    return { Program: check, StyleSheet: check };
  },
};
