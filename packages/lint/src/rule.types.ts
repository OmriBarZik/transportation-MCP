/** A node of the syntax tree, with the fields our rules read (of ESTree's, as ESLint gives them). */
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
  /** A property's or an attribute's name; `computed` when it is worked out. */
  key?: LintNode;
  computed?: boolean;
  object?: LintNode;
  /** What an attribute between braces holds, or a value with its type. */
  expression?: unknown;
  /** The two sides of `first ? this : that`. */
  consequent?: LintNode;
  alternate?: LintNode;
  /** The words of a template text, around its `${}`. */
  quasis?: { value: { cooked?: string } }[];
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

/** A place in a file. */
export type SourcePlace = { line: number; column: number };

/** From one place in a file to another. */
export type SourceSpan = { start: SourcePlace; end: SourcePlace };

/** A comment, of a script or of a stylesheet. */
export type LintComment = { value: string; loc: SourceSpan };

/** What a rule reports: where, which message, and the words to put in it. */
export type LintReport = { messageId: string; data: Record<string, string> } & (
  { node: LintNode } | { loc: SourceSpan }
);

/** A file, as ESLint gives it to a rule: a script or a page, or a stylesheet, which has `comments`. */
export type LintSource = {
  scopeManager: ScopeManager;
  ast: { type: string };
  comments?: LintComment[];
  getAllComments?: () => LintComment[];
};

/** What ESLint gives a rule for one file. */
export type LintContext = {
  sourceCode: LintSource;
  report: (report: LintReport) => void;
};

/** The functions a rule has called for each node that matches the selector. */
export type LintVisitor = Record<string, (node: LintNode) => void>;

/** A lint rule. */
export type LintRule = {
  meta: { type: "suggestion"; schema: []; messages: Record<string, string> };
  create: (context: LintContext) => LintVisitor;
};
