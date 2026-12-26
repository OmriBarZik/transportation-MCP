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
   * Only the show_* tools have it, never a data tool: the view comes once,
   * after the text answer to a timetable question, or when the user asks to see it.
   */
  view?: boolean;
  /**
   * Only the view may call it (MCP Apps visibility "app"): hosts leave it out
   * of the model's tools. Used for the view's own refreshes.
   */
  appOnly?: boolean;
  /** Whether the tool is offered on this server (e.g. only once its data source is configured). Default: always. */
  enabled?: (service: TransitService) => boolean;
  run: (call: RunProps<Input>) => Promise<unknown>;
};

/** A registered tool, with its input type erased so tools of any shape fit in one list. */
export type TransitTool = {
  listing: Tool;
  /** Only the view calls it; hosts hide it from the model, and lists for assistants leave it out. */
  appOnly: boolean;
  enabled: (service: TransitService) => boolean;
  call: (call: CallProps) => Promise<CallToolResult>;
};

/** The `inputSchema` of an MCP tool listing (a JSON Schema object). */
export type ToolInputSchema = Tool["inputSchema"];

export type ToolSuccessProps = { data: unknown; view: boolean };

export type DocumentedProps<Schema extends Type> = {
  schema: Schema;
  description: string;
  /** Wording of validation errors, instead of arktype's own. */
  expected?: string;
};

export type RunProps<Input extends object> = {
  service: TransitService;
  args: Type<Input>["infer"];
};

export type CallProps = { service: TransitService; args: unknown };
