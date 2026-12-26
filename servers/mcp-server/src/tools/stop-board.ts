import { type } from "arktype";
import { documented } from "./tool.ts";
import { clockTime, lineRef, serviceDate, stopCode, toStop, viewLanguage } from "./shared.ts";
import type { JsonObject } from "../service.types.ts";
import type { StopBoardProps } from "./stop-board.types.ts";

/** The arguments of a stop's board, shared by show_stop_view and the view's own refresh. */
export const stopBoardInput = type({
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
  "to_stop?": toStop,
  "date?": serviceDate,
  "from_time?": clockTime("Start time HH:MM Israel time, for the planned timetable."),
  "language?": viewLanguage,
});

/**
 * The data of a stop's board: live arrivals by default, the planned timetable
 * when asked or when a date or time is given, with the view's language.
 */
export async function stopBoard({ service, args }: StopBoardProps): Promise<JsonObject> {
  const planned = args.planned === true || args.date !== undefined || args.from_time !== undefined;
  const data = planned
    ? await service.getStopSchedule({
        stop_code: args.stop_code,
        line: args.line,
        line_ref: args.line_ref,
        to_stop: args.to_stop,
        date: args.date,
        from_time: args.from_time,
      })
    : await service.getStopArrivals({
        stop_code: args.stop_code,
        line: args.line,
        line_ref: args.line_ref,
        to_stop: args.to_stop,
      });
  return { ...data, view_language: args.language };
}
