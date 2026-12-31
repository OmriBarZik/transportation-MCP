/** A node of the syntax tree, with the fields the closure rules read (of ESTree's, as ESLint gives them). */
export type LintNode = {
  type: string;
  parent?: LintNode;
  name?: string;
  callee?: LintNode;
  arguments?: LintNode[];
  property?: LintNode;
  properties?: LintNode[];
  argument?: LintNode;
  left?: LintNode;
  right?: LintNode;
  init?: LintNode;
  value?: unknown;
  body?: unknown;
  test?: unknown;
  update?: unknown;
};

/** Where a variable was declared. */
export type LintDefinition = { type: string; node: LintNode };

/** A variable, in the scope that declares it. */
export type LintVariable = { name: string; scope: LintScope; defs: LintDefinition[] };

/** One use of a name; `resolved` is the variable it means, when this file declares it. */
export type LintReference = {
  identifier: LintNode;
  resolved: LintVariable | null;
  isValueReference?: boolean;
};

/** A scope; `through` holds the names used in it (or deeper) that it doesn't declare. */
export type LintScope = {
  type: string;
  upper: LintScope | null;
  through: LintReference[];
  references: LintReference[];
};

/** What ESLint keeps of a file's scopes. */
export type ScopeManager = {
  scopes: LintScope[];
  acquire: (node: LintNode) => LintScope | null;
};

/** What a rule reports: where, which message, and the words to put in it. */
export type LintReport = { node: LintNode; messageId: string; data: Record<string, string> };

/** What ESLint gives a rule for one file. */
export type LintContext = {
  sourceCode: { scopeManager: ScopeManager };
  report: (report: LintReport) => void;
};

/** The functions a rule has called for each node that matches the selector. */
export type LintVisitor = Record<string, (node: LintNode) => void>;

/** A lint rule. */
export type LintRule = {
  meta: { type: "suggestion"; schema: []; messages: Record<string, string> };
  create: (context: LintContext) => LintVisitor;
};

export type CapturedByProps = { fn: LintNode; scopes: ScopeManager };

export type UsedByProps = { fns: LintNode[]; scopes: ScopeManager };

export type FunctionOfProps = { node: LintNode | undefined; scopes: ScopeManager };

export type HiddenCapturesProps = {
  fns: LintNode[];
  captured: ReadonlySet<LintVariable>;
  scopes: ScopeManager;
};
