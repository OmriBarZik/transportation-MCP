import { type } from "arktype";
import { UserError, errorMessage } from "../errors.ts";
import type { Type } from "arktype";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { ToolDefinition, ToolInputSchema, TransitTool } from "./tool.types.ts";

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
export function documented<Schema extends Type>(
  schema: Schema,
  description: string,
  expected: string = schema.description,
): Schema {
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

/** Successful tool result: pretty JSON as text. */
function toolSuccess(data: unknown): CallToolResult {
  return { content: [{ type: "text", text: JSON.stringify(data, null, 1) }] };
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
    },
    call: async (service, args) => {
      const parsed = definition.input(args ?? {});
      if (parsed instanceof type.errors) {
        return toolFailure(new UserError(`Invalid arguments:\n${parsed.summary}`));
      }
      try {
        return toolSuccess(await definition.run(service, parsed));
      } catch (error) {
        return toolFailure(error);
      }
    },
  };
}
