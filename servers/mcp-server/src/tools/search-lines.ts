import { type } from "arktype";
import { defineTool, documented } from "./tool.ts";

const MODES = [
  "bus",
  "rail",
  "light_rail",
  "subway",
  "share_taxi",
  "cable_car",
  "demand_responsive",
  "ferry",
] as const;

/** `search_lines`: find line_refs by number, operator, text or mode. */
export const searchLines = defineTool({
  name: "search_lines",
  title: "Search lines",
  description:
    "Find lines (routes) by public number and/or operator and/or text in origin/destination (e.g. line_number='480', text='ירושלים'). Each direction/variant has its own line_ref. mode can be bus, rail, light_rail, share_taxi, cable_car.",
  input: type({
    "line_number?": documented({
      schema: type("string <= 200"),
      description: "Public line number, e.g. '1', '480', or a train number.",
    }),
    "operator?": documented({
      schema: type("string <= 200"),
      description: "Operator name (Hebrew/English) or operator_id, e.g. 'Egged', 'דן', '3'.",
    }),
    "text?": documented({
      schema: type("string <= 200"),
      description:
        "Words that must appear in origin/destination (city or stop), Hebrew or English.",
    }),
    "mode?": type.enumerated(...MODES),
    "limit?": documented({
      schema: type("1 <= number.integer <= 200"),
      description: "Max results (default 30).",
    }),
  }),
  run: async ({ service, args }) => await service.searchLines(args),
});
