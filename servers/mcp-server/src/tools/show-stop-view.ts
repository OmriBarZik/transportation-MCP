import { type } from "arktype";
import { defineTool, documented } from "./tool.ts";
import { clockTime, lineRef, serviceDate, stopCode, viewLanguage } from "./shared.ts";

/**
 * `show_stop_view`: a stop's timetable shown as a view. The data tools answer
 * in text; this one comes once, last, when the question was a stop's timetable.
 */
export const showStopView = defineTool({
  name: "show_stop_view",
  title: "Show a stop's timetable",
  description:
    "Shows a stop's timetable as a visual board in clients that support it. Call it ONCE, as the LAST step, when the user asked for a stop's timetable or when a bus or train comes there: first answer in text with get_stop_arrivals or get_stop_schedule, then call this with the same stop_code (and line, line_ref, date, from_time) and the user's language. Never call it twice in one answer or instead of the text answer, and not for other questions (finding stops, a line's route, vehicle positions). Also call it when the user asks to see a stop's board or table. Live arrivals by default; planned times with planned=true, or when date or from_time is given.",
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
