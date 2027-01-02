import type { CssNodePlain, DeclarationPlain, RulePlain, SelectorPlain } from "@eslint/css-tree";
import type { RuleOfProps } from "./icon-sets-itself.types.ts";
import type { LintContext, LintNode, LintRule, LintVisitor } from "./rule.types.ts";
import { isStylesheet } from "./stylesheet.ts";

/** How large a drawing is, whether it may be squeezed, and which way it points. */
const ICONS_OWN =
  /^(?:(?:min-|max-)?(?:(?:block|inline)-size|width|height)|flex(?:-(?:grow|shrink|basis))?|transform|rotate|scale)$/;

/** True for a declaration in a stylesheet. */
function isDeclaration(node: LintNode | CssNodePlain): node is DeclarationPlain {
  return node.type === "Declaration";
}

/** True for a selector that ends on a drawing: `.button svg` and `[data-icon="back"]`, but not `svg text`. */
function endsOnIcon(selector: SelectorPlain): boolean {
  const { children } = selector;
  const last = children.slice(children.findLastIndex(({ type }) => type === "Combinator") + 1);
  return last.some((node) => {
    switch (node.type) {
      case "TypeSelector":
        return node.name.toLowerCase() === "svg";
      case "AttributeSelector":
        return node.name.name === "data-icon";
      case "PseudoClassSelector":
        return (
          (node.name === "is" || node.name === "where") &&
          (node.children ?? []).some(
            (list) => list.type === "SelectorList" && listEndsOnIcon(list.children),
          )
        );
      default:
        return false;
    }
  });
}

/** True when one of the selectors ends on a drawing. */
function listEndsOnIcon(selectors: readonly CssNodePlain[]): boolean {
  return selectors.some((selector) => selector.type === "Selector" && endsOnIcon(selector));
}

/** The rule a declaration is in, also through an `@media` inside it. */
function ruleOf({ node, sheet }: RuleOfProps): RulePlain | undefined {
  let holder = sheet.getParent(node);
  while (holder && holder.type !== "Rule") {
    holder = sheet.getParent(holder);
  }
  return holder;
}

/**
 * Refuses a stylesheet that says how large an icon is or which way it points.
 * `Icon` says so once for all of them, so they are alike wherever they stand.
 */
export const iconSetsItself: LintRule = {
  meta: {
    type: "suggestion",
    schema: [],
    messages: {
      iconsOwn:
        '`{{property}}` of an icon is for Icon to say, so leave it out. It has two sizes (`size="small"` is the other one), never shrinks, and turns an arrow around in Hebrew. (rule 4 in .claude/rules/design-system.md)',
    },
  },
  create(context: LintContext): LintVisitor {
    const { sourceCode: sheet } = context;
    if (!isStylesheet(sheet)) {
      return {};
    }
    return {
      Declaration: (node) => {
        if (!isDeclaration(node) || !node.loc || !ICONS_OWN.test(node.property)) {
          return;
        }
        const prelude = ruleOf({ node, sheet })?.prelude;
        if (prelude?.type === "SelectorList" && listEndsOnIcon(prelude.children)) {
          const { property } = node;
          const from = node.loc.start.offset;
          const loc = {
            start: sheet.getLocFromIndex(from),
            end: sheet.getLocFromIndex(from + property.length),
          };
          context.report({ loc, messageId: "iconsOwn", data: { property } });
        }
      },
    };
  },
};
