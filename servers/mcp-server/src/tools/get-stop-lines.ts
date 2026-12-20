import { type } from "arktype";
import { defineTool } from "./tool.ts";
import { serviceDate, stopCode } from "./shared.ts";

/** `get_stop_lines`: lines serving a stop on a date. */
export const getStopLines = defineTool({
  name: "get_stop_lines",
  title: "Lines serving a stop",
  description:
    "All lines that stop at a stop on a date, with destination, operator, number of trips and first/last times.",
  view: true,
  input: type({
    stop_code: stopCode,
    "date?": serviceDate,
  }),
  run: async (service, args) => await service.getStopLines(args),
});
