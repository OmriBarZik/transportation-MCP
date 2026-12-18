import { z } from "zod";
import { UserError } from "../errors.ts";

/** Annotations shared by every tool: all of them only read public data. */
export const READ_ONLY = {
  readOnlyHint: true,
  openWorldHint: true,
  idempotentHint: true,
  destructiveHint: false,
} as const;

export const stopCodeSchema = z
  .string()
  .regex(/^\d{1,6}$/, "stop_code is the numeric code on the stop sign, e.g. 21472")
  .describe('Stop code — the number on the stop sign (e.g. "21472"). Get it from search_stops.');

export const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .optional()
  .describe(
    "Service date YYYY-MM-DD (Israel time). Defaults to today. The MOT feed covers roughly the next 2 months.",
  );

export const lineRefSchema = z
  .string()
  .regex(/^\d+(,\d+)*$/)
  .describe(
    "line_ref (GTFS route_id / SIRI LineRef) from search_lines, get_stop_lines or get_stop_arrivals.",
  );

export const fromTimeSchema = z.string().regex(/^\d{1,2}:\d{2}$/);

/** Successful tool result: pretty JSON as text. */
function toolSuccess(data: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(data, null, 1) }] };
}

/** Failed tool result. Input mistakes are shown as-is; anything else is an upstream error. */
function toolFailure(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  const prefix = error instanceof UserError ? "" : "Upstream data source error: ";
  return { isError: true, content: [{ type: "text" as const, text: prefix + message }] };
}

/** Wrap a service call as an MCP tool handler that never throws. */
export function toolHandler<Args>(handler: (args: Args) => Promise<unknown>) {
  return async (args: Args) => {
    try {
      return toolSuccess(await handler(args));
    } catch (error) {
      return toolFailure(error);
    }
  };
}
