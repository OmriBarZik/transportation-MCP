import { defineTool } from "./tool.ts";
import { stopBoard, stopBoardInput } from "./stop-board.ts";

/**
 * `show_stop_view`: a stop's timetable shown as a view. The data tools answer
 * in text; this one comes once, last, when the question was a stop's timetable.
 */
export const showStopView = defineTool({
  name: "show_stop_view",
  title: "Show a stop's timetable",
  description:
    "Shows a stop's timetable as a visual board in clients that support it. Call it ONCE, as the LAST step, when the user asked for a stop's timetable or when a bus or train comes there: first answer in text with get_stop_arrivals or get_stop_schedule, then call this with the same stop_code (and line, line_ref, to_stop, date, from_time) and the user's language. Never call it twice in one answer or instead of the text answer, and not for other questions (finding stops, a line's route, vehicle positions). Also call it when the user asks to see a stop's board or table. Live arrivals by default; planned times with planned=true, or when date or from_time is given. A live board keeps itself up to date for a while, so there is no need to call it again for fresh times.",
  view: true,
  input: stopBoardInput,
  run: stopBoard,
});
