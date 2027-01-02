import { checkScript } from "./script-styles.ts";
import { checkStylesheet, isStylesheet } from "./stylesheet.ts";
import type { LintContext, LintRule, LintVisitor } from "./rule.types.ts";

/**
 * Refuses a value that a design token should give: a colour, a gap, a type
 * size, a weight, a line height, a font, a corner, an edge, a shadow, the
 * height of a button or the width where a layout changes. It reads stylesheets, and the styles that scripts and pages set.
 */
export const useTokens: LintRule = {
  meta: {
    type: "suggestion",
    schema: [],
    messages: {
      byHand:
        "`{{found}}` is written by hand. {{advice}} (rule 4 in .claude/rules/design-system.md)",
    },
  },
  create(context: LintContext): LintVisitor {
    const { sourceCode } = context;
    return isStylesheet(sourceCode)
      ? checkStylesheet({ context, sheet: sourceCode })
      : checkScript(context);
  },
};
