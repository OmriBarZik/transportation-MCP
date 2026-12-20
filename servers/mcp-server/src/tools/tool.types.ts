import type { Type } from "arktype";
import type { CallToolResult, Tool } from "@modelcontextprotocol/sdk/types.js";
import type { TransitService } from "../service.ts";

/** How a tool is written: an arktype input schema and a typed service call. */
export type ToolDefinition<Input extends object> = {
  name: string;
  title: string;
  description: string;
  /** Validates the arguments; its JSON Schema is what clients see as `inputSchema`. */
  input: Type<Input>;
  /**
   * Show the result in the timetable and map view (MCP Apps). The result then
   * also carries its data, with a GeoJSON `map`, as `structuredContent`.
   * Only for the tools where a picture is the answer (live arrivals, a line on
   * a map), so a conversation shows the view once or twice, not on every reply.
   */
  view?: boolean;
  /** Whether the tool is offered on this server (e.g. only once its data source is configured). Default: always. */
  enabled?: (service: TransitService) => boolean;
  run: (service: TransitService, args: Type<Input>["infer"]) => Promise<unknown>;
};

/** A registered tool, with its input type erased so tools of any shape fit in one list. */
export type TransitTool = {
  listing: Tool;
  enabled: (service: TransitService) => boolean;
  call: (service: TransitService, args: unknown) => Promise<CallToolResult>;
};

/** The `inputSchema` of an MCP tool listing (a JSON Schema object). */
export type ToolInputSchema = Tool["inputSchema"];
