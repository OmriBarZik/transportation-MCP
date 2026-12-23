import { type } from "arktype";
import { defineTool, documented } from "./tool.ts";
import { serviceDate, stopCode } from "./shared.ts";

/** `get_stop`: details, nearby stops and lines of one stop. */
export const getStop = defineTool({
  name: "get_stop",
  title: "Stop details",
  description:
    "Details of one stop: name, address, coordinates, nearby stops (e.g. the stop across the street), and all lines that serve it on a date with first/last times.",
  input: type({
    stop_code: stopCode,
    "include_lines?": documented({
      schema: type("boolean"),
      description: "Include the lines serving this stop (default true).",
    }),
    "date?": serviceDate,
  }),
  run: async ({ service, args }) => await service.getStop(args),
});
