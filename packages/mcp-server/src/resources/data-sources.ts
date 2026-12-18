import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

export const DATA_SOURCES_MD = `# Israeli public transport data sources

All Israeli journey-planning apps (Moovit, HopOn, Google Maps, Waze, the operators' apps, Kol-Kav *8787) consume the same two official feeds published by the **Ministry of Transport (MOT) – National Public Transport Authority**:

| Feed | What | How this server uses it |
|---|---|---|
| **GTFS** (static) — https://gtfs.mot.gov.il/gtfsfiles/israel-public-transportation.zip | Stops, lines, operators, full timetables. Updated nightly, ~2 months ahead. | Stops/lines/operators are downloaded (only the needed tables, via HTTP range requests) and indexed locally. |
| **SIRI-SM** (real-time) — http://moran.mot.gov.il:110/Channels/HTTPChannel/SmQuery/2.8/ | Live ETAs + vehicle GPS for each stop, produced from operator AVL systems. Requires a free MOT key bound to a fixed IP. | \`get_stop_arrivals\`. Directly when \`MOT_SIRI_API_KEY\` is set, otherwise via the public **curlbus.app** proxy of the same feed (through the separate curlbus-relay server). |

Additional community infrastructure:

* **Open Bus Stride** (Hasadna – the Public Knowledge Workshop) — https://open-bus-stride-api.hasadna.org.il — a public database of every daily GTFS feed and every SIRI vehicle position since 2019. Used for timetables (stop_times) and recent vehicle positions.
* **curlbus** (open source, github.com/elad661/curlbus) — a key-less JSON/terminal proxy of MOT SIRI.

Not used (yet): Israel Railways' own website API (live platform & delay data; requires a subscription key), and crowdsourced data (Moovit/Waze user reports), which is proprietary.

Identifiers: \`stop_code\` = number on the stop sign (GTFS stop_code = SIRI MonitoringRef). \`line_ref\` = GTFS route_id = SIRI LineRef (one direction/variant of a line). \`makat\` = the MOT's official line licence number shared by both directions.
`;

/** Register the `israel-transit://data-sources` resource (where the data comes from). */
export function registerDataSourcesResource(server: McpServer): void {
  server.registerResource(
    "data-sources",
    "israel-transit://data-sources",
    {
      title: "Where the data comes from",
      description: "Explanation of the Israeli public transport data sources",
      mimeType: "text/markdown",
    },
    async (uri) => ({
      contents: [{ uri: uri.href, mimeType: "text/markdown", text: DATA_SOURCES_MD }],
    }),
  );
}
