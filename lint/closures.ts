import type {
  CapturedByProps,
  FunctionOfProps,
  HiddenCapturesProps,
  LintContext,
  LintNode,
  LintRule,
  LintScope,
  LintVariable,
  LintVisitor,
  UsedByProps,
} from "./closures.types.ts";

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

/** Methods that keep the function they are given: listeners, and the collections' own. */
const KEEPING_METHODS = new Set(["add", "on", "once", "push", "set", "unshift"]);

/** True for a function that runs (and not a type, or a declaration without a body). */
function isFunction(node: LintNode): boolean {
  return (
    node.type === "FunctionDeclaration" ||
    node.type === "FunctionExpression" ||
    node.type === "ArrowFunctionExpression"
  );
}

/** True for a variable that lives as long as the file: module level, an import or a global. */
function isTopLevel(scope: LintScope): boolean {
  return scope.type === "module" || scope.type === "global";
}

/** The variables of the functions around it that a function reads or writes itself. */
function capturedBy({ fn, scopes }: CapturedByProps): Set<LintVariable> {
  const captured = new Set<LintVariable>();
  for (const { resolved, isValueReference } of scopes.acquire(fn)?.through ?? []) {
    if (resolved && isValueReference !== false && !isTopLevel(resolved.scope)) {
      captured.add(resolved);
    }
  }
  return captured;
}

/** The function a variable was declared as, if it was. */
function declaredFunction(variable: LintVariable): LintNode | undefined {
  for (const { type, node } of variable.defs) {
    // A parameter's node is the function it belongs to, not its value.
    const declared = type === "FunctionName" ? node : type === "Variable" ? node.init : undefined;
    if (declared && isFunction(declared)) {
      return declared;
    }
  }
  return undefined;
}

/** What some functions capture, and what the functions they call capture in turn. */
function usedBy({ fns, scopes }: UsedByProps): Set<LintVariable> {
  const used = new Set<LintVariable>();
  const waiting = [...fns];
  const seen = new Set<LintNode>();
  for (let fn = waiting.pop(); fn; fn = waiting.pop()) {
    if (seen.has(fn)) {
      continue;
    }
    seen.add(fn);
    for (const variable of capturedBy({ fn, scopes })) {
      used.add(variable);
      const called = declaredFunction(variable);
      if (called) {
        waiting.push(called);
      }
    }
  }
  return used;
}

/** The function a value is: written in place, or named and declared inside another function. */
function functionOf({ node, scopes }: FunctionOfProps): LintNode | undefined {
  if (!node || isFunction(node)) {
    return node;
  }
  if (node.type !== "Identifier") {
    return undefined;
  }
  for (const scope of scopes.scopes) {
    const use = scope.references.find((reference) => reference.identifier === node);
    if (use?.resolved && !isTopLevel(use.resolved.scope)) {
      return declaredFunction(use.resolved);
    }
  }
  return undefined;
}

/** The functions of a value that is kept: the function itself, or each one of an object of them. */
function keptFunctions({ node, scopes }: FunctionOfProps): LintNode[] {
  const values =
    node?.type === "ObjectExpression"
      ? (node.properties ?? []).map((property) => property.value)
      : [node];
  return values.flatMap((value) => functionOf({ node: asNode(value), scopes }) ?? []);
}

/** The value as a node, when it is one. */
function asNode(value: unknown): LintNode | undefined {
  return isNode(value) ? value : undefined;
}

/** True for a node of the syntax tree. */
function isNode(value: unknown): value is LintNode {
  return typeof value === "object" && value !== null && "type" in value;
}

/**
 * What a call keeps after it returns: what `setInterval` is given, or a
 * listener or an item given to one of `KEEPING_METHODS`.
 */
function keptByCall(call: LintNode): LintNode[] {
  const callee = call.callee;
  const keeps =
    callee?.type === "Identifier"
      ? callee.name === "setInterval"
      : KEEPING_METHODS.has(callee?.property?.name ?? "");
  return keeps ? (call.arguments ?? []) : [];
}

/**
 * The variables that kept functions hold without using them. All functions
 * made in one scope share it, so a variable that any of them captures stays
 * in memory for as long as the longest-lived one.
 */
function hiddenCaptures({ fns, captured, scopes }: HiddenCapturesProps): LintVariable[] {
  const used = usedBy({ fns, scopes });
  const around = new Set<LintScope>();
  for (const fn of fns) {
    for (let scope = scopes.acquire(fn)?.upper; scope && !isTopLevel(scope); scope = scope.upper) {
      around.add(scope);
    }
  }
  return [...captured].filter((variable) => around.has(variable.scope) && !used.has(variable));
}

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

/** Names for a message: `first`, `second`. */
function nameList(variables: Iterable<LintVariable>): string {
  return [...variables].map((variable) => `\`${variable.name}\``).join(", ");
}

/** Refuses a function that captures variables and is made again for every row. */
const noClosurePerRow: LintRule = {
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

/** Refuses a function that is kept and holds a variable only another function uses. */
const noHiddenCapture: LintRule = {
  meta: {
    type: "suggestion",
    schema: [],
    messages: {
      hidden:
        "This function is kept after the call, and keeps {{names}} in memory without using it: another function here captures it. Make the kept function in a function of its own that takes only what it needs as props (rule 2 in .claude/rules/performance.md).",
    },
  },
  create(context: LintContext): LintVisitor {
    const scopes = context.sourceCode.scopeManager;
    const captured = new Set<LintVariable>();
    const kept: LintNode[] = [];
    return {
      ":function": (fn) => {
        for (const variable of capturedBy({ fn, scopes })) {
          captured.add(variable);
        }
      },
      CallExpression: (call) => {
        kept.push(...keptByCall(call));
      },
      "ReturnStatement[argument]": (statement) => {
        kept.push(...(statement.argument ? [statement.argument] : []));
      },
      "AssignmentExpression[left.type='MemberExpression']": (assignment) => {
        kept.push(...(assignment.right ? [assignment.right] : []));
      },
      "Program:exit": () => {
        for (const node of kept) {
          const fns = keptFunctions({ node, scopes });
          const hidden = hiddenCaptures({ fns, captured, scopes });
          if (hidden.length > 0) {
            context.report({ node, messageId: "hidden", data: { names: nameList(hidden) } });
          }
        }
      },
    };
  },
};

/** The lint plugin for the closure rules in .claude/rules/performance.md, loaded by bunfig.toml. */
export default {
  meta: { name: "closures" },
  rules: { "no-closure-per-row": noClosurePerRow, "no-hidden-capture": noHiddenCapture },
};
