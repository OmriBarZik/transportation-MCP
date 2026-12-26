import { defineTool } from "./tool.ts";
import { stopBoard, stopBoardInput } from "./stop-board.ts";

/**
 * `refresh_stop_board`: the stop board's own refresh. Only the view calls it
 * (MCP Apps visibility "app"), so hosts leave it out of the model's tools.
 */
export const refreshStopBoard = defineTool({
  name: "refresh_stop_board",
  title: "Refresh a stop's board",
  description:
    "Used only by the stop board view to update itself. Do not call it: use get_stop_arrivals or get_stop_schedule for times, and show_stop_view to show a board.",
  view: true,
  appOnly: true,
  input: stopBoardInput,
  run: stopBoard,
});
