/** The types of fill.client.js, for a TypeScript file that calls it. */
export function fill<Node extends Element>(props: { node: Node; data: unknown }): Node;
export function say<Node extends Element>(props: {
  node: Node;
  words: Readonly<Record<string, string>>;
}): Node;
