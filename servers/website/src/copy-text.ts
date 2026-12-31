import type { CopyTextProps } from "./copy-text.types.ts";

/** What people copy for an app: a message, a command, a settings file or the address itself. */
export function copyText({ app, mcpUrl }: CopyTextProps): string {
  if (app === "claude-code") {
    return `claude mcp add --scope user --transport http israel-transit ${mcpUrl}`;
  }
  if (app === "grok-bot") {
    // "custom MCP server" keeps the bot from looking for a plugin of that name.
    return `Add a custom MCP server called israel-transit at ${mcpUrl}`;
  }
  if (app === "muse") {
    return `Create a custom connector to Israel Transit. It is a hosted MCP server over streamable HTTP at ${mcpUrl} and needs no sign-in. Test it, and save it so you can use it in every conversation.`;
  }
  if (app === "grok-build") {
    return JSON.stringify({ mcpServers: { "israel-transit": { url: mcpUrl } } }, null, 2);
  }
  return mcpUrl;
}
