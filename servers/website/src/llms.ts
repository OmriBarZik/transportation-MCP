import { REPOSITORY } from "./addresses.ts";
import type { LlmsTxtProps } from "./llms.types.ts";

/**
 * Every tool the MCP server lists, with one line each. The website's test
 * checks the names against the MCP server's own list, so they can't drift.
 */
export const LLMS_TOOLS: readonly (readonly [string, string])[] = [
  [
    "search_stops",
    "find a stop by name (Hebrew or English), city or coordinates; gives its stop_code",
  ],
  ["get_stop", "details of one stop: name, city, location, platforms"],
  [
    "get_stop_arrivals",
    "live arrival times at a stop, all lines or one line, or only those going on to another stop (to_stop)",
  ],
  [
    "get_nearby_departures",
    "what leaves around a point in the next minutes, each line at its nearest stop, live",
  ],
  [
    "get_stop_schedule",
    "the planned timetable at a stop, for any date, optionally only trips going on to another stop (to_stop)",
  ],
  ["get_stop_lines", "the lines that call at a stop"],
  ["search_lines", "find a line by its number, operator or route"],
  ["get_line_stops", "the ordered stops of one line and direction"],
  ["get_line_schedule", "the planned timetable of a line, for any date"],
  ["get_trip", "one run of a line: where it is, how late, and when it reaches each stop"],
  ["get_line_vehicles", "recent positions of the vehicles on a line"],
  [
    "get_route_times",
    "live times along routes the assistant planned, with whether each change between lines still works",
  ],
  [
    "get_service_alerts",
    "service changes and disruptions (listed only once the server has the Ministry's key)",
  ],
  ["list_operators", "the bus, train, light rail and share-taxi operators"],
  ["get_data_sources_status", "whether each data source is up and how fresh its data is"],
  [
    "show_stop_view",
    "a visual board of a stop's arrivals that keeps itself up to date, for apps that show MCP views",
  ],
  ["show_line_map", "a map of a line and its vehicles, for apps that show MCP views"],
  [
    "show_routes",
    "the routes the assistant planned, side by side with live times, for apps that show MCP views",
  ],
];

/**
 * `/llms.txt` (llmstxt.org): what the site and the MCP server are, in plain
 * Markdown for language models and agents, built from the configured
 * addresses so a move to another domain needs no change here.
 */
export function renderLlmsTxt({ siteUrl, mcpUrl }: LlmsTxtProps): string {
  const tools = LLMS_TOOLS.map(([name, text]) => `- \`${name}\`: ${text}`).join("\n");
  return `# Israel Transit MCP

> A free, open MCP server for public transport in Israel: live arrival times, timetables, stops, lines and vehicle positions for every bus, train, light rail and share-taxi line, from the Ministry of Transport's official data. No account, no key.

The server doesn't plan routes: it gives the data, and the model plans the trip with it. All times are Israel local time (Asia/Jerusalem). Service is reduced on Friday afternoon, Saturday and holidays.

## Connect

- MCP address (Streamable HTTP, no authentication): ${mcpUrl}
- Claude Code: \`claude mcp add --scope user --transport http israel-transit ${mcpUrl}\`
- Any MCP client: add a remote server with the address above.

## Tools

${tools}

A typical question: search_stops to find the stop_code (the number on the stop's sign), then get_stop_arrivals for live times, or get_stop_schedule for a later date.

## Data sources

- Live times: for now through curlbus, an open source project that relays the Ministry of Transport's SIRI feed; a direct connection to the Ministry's SIRI is in the works.
- Timetables, stops and lines: the Ministry of Transport's GTFS files, updated every night.
- Vehicle positions: Open Bus Stride, an open archive by Hasadna (the Public Knowledge Workshop).

## Pages

- [About the server, in Hebrew](${siteUrl}/): what it does and how to add it to each app
- [About the server, in English](${siteUrl}/en): the same page in English

## Optional

- [Source code](${REPOSITORY}): the MCP server, the website and how they are deployed (MIT license)
- [Report a problem](${REPOSITORY}/issues)
`;
}
