import { type } from "arktype";
import { UserError, errorMessage } from "../errors.ts";
import { mapData } from "../ui/map.ts";
import { APP_ONLY_TOOL_META, VIEW_TOOL_META } from "../ui/view.ts";
import type { Type } from "arktype";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type {
  DocumentedProps,
  ToolDefinition,
  ToolInputSchema,
  TransitTool,
  ToolSuccessProps,
} from "./tool.types.ts";

/** Annotations shared by every tool: all of them only read public data. */
const READ_ONLY = {
  readOnlyHint: true,
  openWorldHint: true,
  idempotentHint: true,
  destructiveHint: false,
} as const;

/**
 * Attach a description for clients (it appears in the JSON Schema) while
 * keeping arktype's own wording in validation errors, or `expected` if given.
 */
export function documented<Schema extends Type>({
  schema,
  description,
  expected = schema.description,
}: DocumentedProps<Schema>): Schema {
  return schema.configure({ description, expected: () => expected });
}

/** The JSON Schema of an arktype object schema, as an MCP `inputSchema`. */
export function jsonSchemaOf(schema: Type): ToolInputSchema {
  const json = schema.toJsonSchema();
  if (!("type" in json) || json.type !== "object") {
    throw new Error("Tool and prompt input schemas must be objects");
  }
  const { $schema: _dialect, ...objectSchema } = json;
  return { ...objectSchema, type: "object" };
}

/** True for a plain JSON object. */
function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Successful tool result: compact JSON as text, which every client gets as
 * before. For a tool with a view, the same data is also `structuredContent`
 * for the view, plus `map`: its places as GeoJSON for any client map.
 */
function toolSuccess({ data, view }: ToolSuccessProps): CallToolResult {
  const result: CallToolResult = {
    content: [{ type: "text", text: JSON.stringify(data) }],
  };
  if (view && isObject(data)) {
    const map = mapData(data);
    result.structuredContent = map ? { ...data, map } : data;
  }
  return result;
}

/** Failed tool result. Input mistakes are shown as-is; anything else is an upstream error. */
function toolFailure(error: unknown): CallToolResult {
  const prefix = error instanceof UserError ? "" : "Upstream data source error: ";
  return { isError: true, content: [{ type: "text", text: prefix + errorMessage(error) }] };
}

/**
 * Turn a definition into a registered tool: its listing for `tools/list`,
 * and a call that validates the arguments and never throws (failures become
 * `isError` results the model can read and correct).
 */
export function defineTool<Input extends object>(definition: ToolDefinition<Input>): TransitTool {
  return {
    listing: {
      name: definition.name,
      title: definition.title,
      description: definition.description,
      inputSchema: jsonSchemaOf(definition.input),
      annotations: READ_ONLY,
      ...(definition.appOnly
        ? { _meta: APP_ONLY_TOOL_META }
        : definition.view
          ? { _meta: VIEW_TOOL_META }
          : {}),
    },
    appOnly: definition.appOnly === true,
    enabled: definition.enabled ?? ((): boolean => true),
    call: async ({ service, args }) => {
      const parsed = definition.input(args ?? {});
      if (parsed instanceof type.errors) {
        return toolFailure(new UserError(`Invalid arguments:\n${parsed.summary}`));
      }
      try {
        return toolSuccess({
          data: await definition.run({ service, args: parsed }),
          view: definition.view === true,
        });
      } catch (error) {
        return toolFailure(error);
      }
    },
  };
}
