import { type } from "arktype";
import { defineTool } from "./tool.ts";

/** `list_operators`: all operators in the MOT feed. */
export const listOperators = defineTool({
  name: "list_operators",
  title: "List operators",
  description:
    "All public transport operators (agencies) in the MOT feed: Egged, Dan, Metropoline, Israel Railways, light rail operators, etc.",
  input: type({}),
  run: async ({ service }) => await service.listOperators(),
});
