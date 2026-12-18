import { type } from "arktype";
import { McpError, ErrorCode } from "@modelcontextprotocol/sdk/types.js";
import { jsonSchemaOf } from "../tools/tool.ts";
import type { Type } from "arktype";
import type { PromptArgument } from "@modelcontextprotocol/sdk/types.js";
import type { PromptDefinition, TransitPrompt } from "./prompt.types.ts";

/** The MCP argument list of a prompt, derived from its arktype schema (name, description, required). */
function argumentsOf(schema: Type): PromptArgument[] {
  const json = jsonSchemaOf(schema);
  const required = new Set(json.required ?? []);
  return Object.entries(json.properties ?? {}).map(([name, property]) => ({
    name,
    description:
      "description" in property && typeof property.description === "string"
        ? property.description
        : undefined,
    required: required.has(name),
  }));
}

/** Turn a definition into a registered prompt; invalid arguments are a protocol error. */
export function definePrompt<Args extends object>(
  definition: PromptDefinition<Args>,
): TransitPrompt {
  return {
    listing: {
      name: definition.name,
      title: definition.title,
      description: definition.description,
      arguments: argumentsOf(definition.args),
    },
    get: (args) => {
      const parsed = definition.args(args ?? {});
      if (parsed instanceof type.errors) {
        throw new McpError(ErrorCode.InvalidParams, `Invalid arguments:\n${parsed.summary}`);
      }
      return {
        description: definition.description,
        messages: [{ role: "user", content: { type: "text", text: definition.render(parsed) } }],
      };
    },
  };
}
