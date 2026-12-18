import type { Type } from "arktype";
import type { GetPromptResult, Prompt } from "@modelcontextprotocol/sdk/types.js";

/** How a prompt is written: arktype arguments (all strings, as MCP sends them) and a template. */
export type PromptDefinition<Args extends object> = {
  name: string;
  title: string;
  description: string;
  args: Type<Args>;
  render: (args: Type<Args>["infer"]) => string;
};

/** A registered prompt, with its argument type erased so prompts fit in one list. */
export type TransitPrompt = {
  listing: Prompt;
  get: (args: unknown) => GetPromptResult;
};
