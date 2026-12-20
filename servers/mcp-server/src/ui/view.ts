import TRANSIT_VIEW_HTML from "./transit-view.html" with { type: "text" };
import type { ReadResourceResult, Resource } from "@modelcontextprotocol/sdk/types.js";

/** MIME type of an MCP Apps view (SEP-1865, `io.modelcontextprotocol/ui`). */
export const MCP_APP_MIME_TYPE = "text/html;profile=mcp-app";

/** The resource meta every host reads: a host-drawn border, and no outside origins at all. */
/** The view loads OpenStreetMap tiles (images only); everything else is inline. */
const VIEW_META = {
  ui: { prefersBorder: true, csp: { resourceDomains: ["https://tile.openstreetmap.org"] } },
};

/**
 * The timetable and map view, one self-contained page with no external
 * requests (so its CSP needs no domains). MCP Apps hosts, MCP-UI hosts
 * (@mcp-ui implements MCP Apps) and Codex render it next to a tool result.
 */
export const TRANSIT_VIEW_RESOURCE: Resource = {
  uri: "ui://israel-transit/transit-view.html",
  name: "transit-view",
  title: "Timetable and map",
  description: "Timetables, live arrivals and a map of stops, lines and vehicles for tool results",
  mimeType: MCP_APP_MIME_TYPE,
  _meta: VIEW_META,
};

/** `resources/read` for the view. */
export function readTransitView(): ReadResourceResult {
  return {
    contents: [
      {
        uri: TRANSIT_VIEW_RESOURCE.uri,
        mimeType: MCP_APP_MIME_TYPE,
        text: TRANSIT_VIEW_HTML,
        _meta: VIEW_META,
      },
    ],
  };
}

/**
 * Tool `_meta` that links a tool to the view: `ui.resourceUri` (MCP Apps,
 * which MCP-UI and Codex read) and `openai/outputTemplate` (the Apps SDK key
 * that older ChatGPT and Codex builds read). Other clients ignore it.
 */
export const VIEW_TOOL_META = {
  ui: { resourceUri: TRANSIT_VIEW_RESOURCE.uri },
  "openai/outputTemplate": TRANSIT_VIEW_RESOURCE.uri,
};
