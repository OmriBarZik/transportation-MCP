import { type } from "arktype";
import { documented } from "../tools/tool.ts";
import { definePrompt } from "./prompt.ts";

/** `when-is-my-bus`: find when a line (or every line) arrives at a stop. */
export const whenIsMyBus = definePrompt({
  name: "when-is-my-bus",
  title: "When is my bus?",
  description: "Find when a given line arrives at a stop (or all lines at a stop).",
  args: type({
    stop: documented({ schema: type("string"), description: "Stop name, landmark or stop code" }),
    "line?": documented({ schema: type("string"), description: "Line number (optional)" }),
    "city?": documented({ schema: type("string"), description: "City (optional)" }),
  }),
  render: ({ stop, line, city }) => {
    const where = city ? ` in ${city}` : "";
    const question = line ? `When does line ${line} arrive?` : "Which lines arrive soon, and when?";
    const preferred = line ? `line ${line}` : "many lines";
    const lineArgument = line ? ` with line="${line}"` : "";
    return `I'm at "${stop}"${where}. ${question}\n\nUse search_stops to resolve the stop (if several candidates, prefer ones served by ${preferred}; check get_stop_lines if unsure), then get_stop_arrivals${lineArgument}. If there is no live data, fall back to get_stop_schedule and say so.`;
  },
});
