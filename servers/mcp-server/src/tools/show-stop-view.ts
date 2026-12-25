import { type } from "arktype";
import { defineTool, documented } from "./tool.ts";
import { clockTime, lineRef, serviceDate, stopCode, viewLanguage } from "./shared.ts";

/**
 * `show_stop_view`: a stop's timetable shown as a view. Opt-in: the data
 * tools answer in text, and this one is for when the user asks to see it.
 */
export const showStopView = defineTool({
  name: "show_stop_view",
  title: "Show a stop's timetable",
  description:
    "Shows a stop's timetable as a visual view (table and map) in clients that support it. Call this ONLY when the user explicitly asks to see a timetable, a board, a view or a map of a stop (e.g. 'show me the board', 'show it as a table'). To answer a question such as 'when does the bus come', use get_stop_arrivals or get_stop_schedule instead; their text answer is enough. Live arrivals by default; planned times with planned=true, or when date or from_time is given.",
  view: true,
  input: type({
    stop_code: stopCode,
    "planned?": documented({
      schema: type("boolean"),
      description: "Show the planned timetable instead of live arrivals. Default false.",
    }),
    "line?": documented({
      schema: type("string <= 200"),
      description: "Only this public line number.",
    }),
    "line_ref?": lineRef,
    "date?": serviceDate,
    "from_time?": clockTime("Start time HH:MM Israel time, for the planned timetable."),
    "language?": viewLanguage,
  }),
  run: async ({ service, args }) => ({
    ...(args.planned === true || args.date !== undefined || args.from_time !== undefined
      ? await service.getStopSchedule({
          stop_code: args.stop_code,
          line: args.line,
          line_ref: args.line_ref,
          date: args.date,
          from_time: args.from_time,
        })
      : await service.getStopArrivals({
          stop_code: args.stop_code,
          line: args.line,
          line_ref: args.line_ref,
        })),
    view_language: args.language,
  }),
});
