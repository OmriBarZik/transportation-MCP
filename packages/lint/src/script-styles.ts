import { parse, toPlainObject } from "@eslint/css-tree";
import { STEPS } from "./design-tokens.ts";
import { isNode } from "./nodes.ts";
import type { LintContext, LintNode, LintVisitor } from "./rule.types.ts";
import { handWritten } from "./style-values.ts";
import type {
  CheckAttributeProps,
  CheckCallProps,
  CheckObjectProps,
  CheckStyleProps,
  CheckTextProps,
  NameOfProps,
  ReportTextProps,
  ScriptText,
} from "./use-tokens.types.ts";

/** Attributes of a drawing that are a colour. */
const PAINTS = new Set(["fill", "stroke", "color", "stop-color", "flood-color", "lighting-color"]);

/** Stands in a text for what a template works out: a number, so that `${size}px` still reads as a length. */
const WORKED_OUT = "7919";
const WORKED_OUT_ADVICE = "A size that is worked out is no token: pick one by its name.";

/** The texts a value can be: a text, each side of a choice, or a template. */
function textsOf(value: unknown): ScriptText[] {
  if (!isNode(value)) {
    return [];
  }
  switch (value.type) {
    case "Literal":
      return typeof value.value === "string" || typeof value.value === "number"
        ? [{ node: value, text: String(value.value) }]
        : [];
    case "TemplateLiteral":
      return [
        {
          node: value,
          text: (value.quasis ?? []).map((quasi) => quasi.value.cooked ?? "").join(WORKED_OUT),
        },
      ];
    case "ConditionalExpression":
      return [...textsOf(value.consequent), ...textsOf(value.alternate)];
    case "LogicalExpression":
      return [...textsOf(value.left), ...textsOf(value.right)];
    case "JSXExpressionContainer":
    case "TSAsExpression":
    case "TSSatisfiesExpression":
      return textsOf(value.expression);
    default:
      return [];
  }
}

/** The name of a property or a member, when the code writes it: `gap` of `style.gap` and `style["gap"]`. */
function nameOf({ key, computed }: NameOfProps): string {
  if (typeof key?.value === "string") {
    return key.value;
  }
  return computed ? "" : (key?.name ?? "");
}

/** The name CSS uses: `font-size` for `fontSize`. */
function cssName(name: string): string {
  return name.startsWith("--")
    ? name
    : name.replaceAll(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
}

/** Report every value written by hand in the text that a CSS property is set to. */
function reportText({ context, node, property, text }: ReportTextProps): void {
  for (const { found, advice } of handWritten({ property, value: text })) {
    const data = found.includes(WORKED_OUT)
      ? { found: found.replaceAll(WORKED_OUT, "${…}"), advice: WORKED_OUT_ADVICE }
      : { found, advice };
    context.report({ node, messageId: "byHand", data });
  }
}

/** Check what one CSS property is set to. */
function checkStyle({ context, property, value }: CheckStyleProps): void {
  for (const { node, text } of textsOf(value)) {
    reportText({ context, node, property: cssName(property), text });
  }
}

/** Check a text of declarations, as in a `style` attribute. */
function checkDeclarations({ context, node, text }: CheckTextProps): void {
  const list = toPlainObject(
    parse(text, { context: "declarationList", positions: true, onParseError: () => undefined }),
  );
  if (list.type !== "DeclarationList") {
    return;
  }
  for (const item of list.children) {
    if (item.type === "Declaration" && item.value.loc) {
      const value = text.slice(item.value.loc.start.offset, item.value.loc.end.offset);
      reportText({ context, node, property: item.property, text: value });
    }
  }
}

/** Check every property of an object of styles. Its colours by name are found as attributes. */
function checkStyleObject({ context, value }: CheckObjectProps): void {
  for (const { key, computed, value: set } of value.properties ?? []) {
    const property = nameOf({ key, computed });
    if (!PAINTS.has(property)) {
      checkStyle({ context, property, value: set });
    }
  }
}

/** Check an attribute, or a property of an object that will be one: `style`, or a colour of a drawing. */
function checkAttribute({ context, name, value }: CheckAttributeProps): void {
  const inside =
    isNode(value) && value.type === "JSXExpressionContainer" ? value.expression : value;
  if (cssName(name) !== "style") {
    if (PAINTS.has(cssName(name))) {
      checkStyle({ context, property: name, value: inside });
    }
  } else if (isNode(inside) && inside.type === "ObjectExpression") {
    checkStyleObject({ context, value: inside });
  } else {
    for (const text of textsOf(inside)) {
      checkDeclarations({ ...text, context });
    }
  }
}

/** True for `something.style`. */
function isStyleOf(node: LintNode | undefined): boolean {
  return node?.type === "MemberExpression" && node.property?.name === "style";
}

/** Check a call that sets a style, or that asks how wide the window is. */
function checkCall({ context, call }: CheckCallProps): void {
  const { callee, arguments: [first, second] = [] } = call;
  const method = callee?.property?.name ?? callee?.name;
  const [name] = textsOf(first);
  if (method === "setProperty" && isStyleOf(callee?.object) && name) {
    checkStyle({ context, property: name.text, value: second });
  } else if (method === "setAttribute" && name) {
    checkAttribute({ context, name: name.text, value: second });
  } else if (method === "assign" && isStyleOf(first) && second?.type === "ObjectExpression") {
    checkStyleObject({ context, value: second });
  } else if (method === "matchMedia" && name && /\b(?:width|height)\b/.test(name.text)) {
    const steps = [...STEPS.values()].join(", ");
    const advice = `Make it from one of the five steps: VIEWPORTS (${steps}) from @transit/brand.`;
    context.report({
      node: name.node,
      messageId: "byHand",
      data: { found: name.text, advice },
    });
  }
}

/** Check the styles that a script or a page sets. */
export function checkScript(context: LintContext): LintVisitor {
  /** An attribute of a page, however its value is written. */
  const attribute = (node: LintNode): void => {
    const word = isNode(node.name) ? node.name.name : undefined;
    if (typeof word === "string") {
      checkAttribute({ context, name: word, value: node.value });
    }
  };
  return {
    JSXAttribute: attribute,
    AstroTemplateLiteralAttribute: attribute,
    Property: ({ key, computed, value }) => {
      checkAttribute({ context, name: nameOf({ key, computed }), value });
    },
    CallExpression: (call) => {
      checkCall({ context, call });
    },
    "AssignmentExpression[left.type='MemberExpression']": ({ left, right }) => {
      const name = nameOf({ key: left?.property, computed: left?.computed });
      if (isStyleOf(left?.object)) {
        if (name === "cssText") {
          checkAttribute({ context, name: "style", value: right });
        } else {
          checkStyle({ context, property: name, value: right });
        }
      } else if (name === "style") {
        checkAttribute({ context, name, value: right });
      }
    },
  };
}
