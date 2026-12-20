import { afterAll, beforeAll, expect, setSystemTime, test } from "bun:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { readConfig } from "../src/config.ts";
import { createServer } from "../src/server.ts";
import { GtfsStatic } from "../src/sources/gtfs-static.ts";
import {
  ServiceAlertsClient,
  decodeServiceAlerts,
  isActive,
} from "../src/sources/service-alerts.ts";
import { TransitService } from "../src/service.ts";
import { readFields } from "../src/util/protobuf.ts";
import { fixtureFiles } from "./fixtures/gtfs.ts";
import type { Server } from "bun";

type Row = Record<string, unknown>;

const encoder = new TextEncoder();
const NOW = Date.parse("2026-12-20T10:00:00Z") / 1000;

/** A protobuf base-128 varint. */
function varint(value: number): number[] {
  const bytes: number[] = [];
  let rest = value;
  while (rest >= 0x80) {
    bytes.push((rest % 0x80) | 0x80);
    rest = Math.floor(rest / 0x80);
  }
  bytes.push(rest);
  return bytes;
}

/** A varint field. */
function intField(field: number, value: number): number[] {
  return [...varint(field * 8), ...varint(value)];
}

/** A length-delimited field holding a message or bytes. */
function bytesField(field: number, body: number[]): number[] {
  return [...varint(field * 8 + 2), ...varint(body.length), ...body];
}

/** A string field. */
function textField(field: number, value: string): number[] {
  return bytesField(field, [...encoder.encode(value)]);
}

/** A TranslatedString with one translation per language. */
function translated(field: number, texts: Record<string, string>): number[] {
  return bytesField(
    field,
    Object.entries(texts).flatMap(([language, value]) =>
      bytesField(1, [...textField(1, value), ...textField(2, language)]),
    ),
  );
}

/**
 * A recorded-style MOT alerts feed: a detour of line 347 (route 10933) that
 * skips stop 21472 (stop_id 13103), future train works, and a deleted entity.
 */
function sampleFeed(): Uint8Array {
  const detour = [
    ...bytesField(1, [...intField(1, NOW - 3600), ...intField(2, NOW + 3600)]),
    ...bytesField(5, [...textField(2, "10933"), ...textField(5, "13103")]),
    ...intField(6, 10),
    ...intField(7, 4),
    ...translated(10, { he: "קו 347 לא עוצר בעזריאלי", en: "Line 347 skips Azrieli" }),
    ...translated(11, { he: "עקב עבודות", ar: "بسبب الأعمال" }),
    // A fixed32 field the decoder does not know: skipped.
    0x7d,
    1,
    2,
    3,
    4,
  ];
  const works = [
    ...bytesField(1, intField(1, NOW + 86_400)),
    ...bytesField(5, textField(1, "2")),
    ...intField(7, 1),
    ...translated(10, { he: "אין רכבות בשבת" }),
  ];
  return new Uint8Array([
    ...bytesField(1, [...textField(1, "2.0"), ...intField(3, NOW)]),
    ...bytesField(2, [...textField(1, "detour-1"), ...bytesField(5, detour)]),
    ...bytesField(2, [...textField(1, "works-1"), ...bytesField(5, works)]),
    ...bytesField(2, [...textField(1, "gone"), ...intField(2, 1), ...bytesField(5, works)]),
  ]);
}

/** A GtfsStatic loaded from the in-repo fixtures. */
function makeGtfs(): GtfsStatic {
  const gtfs = new GtfsStatic({ url: "", maxAgeHours: 24 });
  gtfs.ingest(fixtureFiles);
  gtfs.loadedAt = new Date();
  return gtfs;
}

/** The object rows of a JSON array. */
function rows(value: unknown): Row[] {
  return Array.isArray(value)
    ? value.filter((item): item is Row => typeof item === "object" && item !== null)
    : [];
}

let feedServer: Server<undefined>;
const requests: URL[] = [];

beforeAll(() => {
  feedServer = Bun.serve({
    port: 0,
    fetch: (request) => {
      requests.push(new URL(request.url));
      return new Response(sampleFeed());
    },
  });
});

afterAll(async () => {
  await feedServer.stop(true);
});

/** A client of the local feed server. */
function feedClient(): ServiceAlertsClient {
  return new ServiceAlertsClient({
    url: `${feedServer.url.href}alerts?Type=all`,
    key: "test-key",
    cacheSeconds: 60,
  });
}

test("decodeServiceAlerts reads texts, periods, entities and enums, and skips deleted entities", () => {
  const feed = decodeServiceAlerts(sampleFeed());
  expect(feed.timestamp?.getTime()).toBe(NOW * 1000);
  expect(feed.alerts.map((alert) => alert.id)).toEqual(["detour-1", "works-1"]);
  const [detour, works] = feed.alerts;
  expect(detour.header).toEqual({ he: "קו 347 לא עוצר בעזריאלי", en: "Line 347 skips Azrieli" });
  expect(detour.description.ar).toBe("بسبب الأعمال");
  expect(detour.cause).toBe("construction");
  expect(detour.effect).toBe("detour");
  expect(detour.informed).toEqual([
    {
      agencyId: undefined,
      routeId: "10933",
      routeType: undefined,
      stopId: "13103",
      tripId: undefined,
      tripRouteId: undefined,
    },
  ]);
  expect(isActive(detour, new Date(NOW * 1000))).toBe(true);
  expect(isActive(works, new Date(NOW * 1000))).toBe(false);
  expect(works.effect).toBe("no_service");
  expect(works.activePeriods[0].end).toBeUndefined();
});

test("readFields rejects a truncated message", () => {
  const bytes = sampleFeed();
  expect(() => readFields(bytes.subarray(0, bytes.length - 3))).toThrow("protobuf");
});

test("ServiceAlertsClient sends the key and reuses a fresh copy", async () => {
  requests.length = 0;
  const client = feedClient();
  const [first, second] = await Promise.all([client.get(), client.get()]);
  await client.get();
  expect(first).toBe(second);
  expect(requests).toHaveLength(1);
  expect(requests[0].pathname).toBe("/alerts");
  expect(requests[0].searchParams.get("Key")).toBe("test-key");
  expect(requests[0].searchParams.get("Type")).toBe("all");
});

test("TransitService.getServiceAlerts filters by stop, line and operator and names what is affected", async () => {
  const service = new TransitService(readConfig({}), {
    gtfs: makeGtfs(),
    alerts: feedClient(),
    platforms: null,
  });
  setSystemTime(new Date(NOW * 1000));
  try {
    const all = await service.getServiceAlerts({});
    const byStop = await service.getServiceAlerts({ stop_code: "21472" });
    const byLine = await service.getServiceAlerts({ line: "347", operator: "מטרופולין" });
    const otherStop = await service.getServiceAlerts({ stop_code: "39907" });
    const upcoming = await service.getServiceAlerts({ operator: "2", include_upcoming: true });
    expect(rows(all.alerts).map((alert) => alert.id)).toEqual(["detour-1"]);
    expect(rows(byStop.alerts)[0]).toMatchObject({
      header_en: "Line 347 skips Azrieli",
      effect: "detour",
      affects: [
        {
          line_ref: "10933",
          line_number: "347",
          stop_code: "21472",
          operator: "מטרופולין (Metropoline)",
        },
      ],
    });
    expect(byLine.count).toBe(1);
    expect(otherStop.count).toBe(0);
    expect(rows(upcoming.alerts).map((alert) => alert.id)).toEqual(["works-1"]);
  } finally {
    setSystemTime();
  }
});

/** The tools a server lists for this service, and whether calling get_service_alerts is accepted. */
async function listed(service: TransitService): Promise<string[]> {
  const server = createServer(service);
  const client = new Client({ name: "test", version: "0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  const { tools } = await client.listTools();
  const hidden = await client
    .callTool({ name: "get_service_alerts", arguments: {} })
    .catch((error: unknown) => error);
  await client.close();
  return [...tools.map((tool) => tool.name), hidden instanceof Error ? "call refused" : "call ok"];
}

test("server lists get_service_alerts only when the alerts feed is configured", async () => {
  const off = await listed(
    new TransitService(readConfig({}), { gtfs: makeGtfs(), platforms: null }),
  );
  const on = await listed(
    new TransitService(readConfig({}), { gtfs: makeGtfs(), platforms: null, alerts: feedClient() }),
  );
  expect(off).not.toContain("get_service_alerts");
  expect(off).toContain("call refused");
  expect(on).toContain("get_service_alerts");
  expect(on).toContain("call ok");
});

test("readConfig turns alerts on only with a URL and a key, falling back to the SIRI key", () => {
  expect(
    readConfig({ MOT_ALERTS_URL: "https://example.test/alerts" }).motAlertsKey,
  ).toBeUndefined();
  const shared = readConfig({
    MOT_ALERTS_URL: "https://example.test/alerts",
    MOT_SIRI_API_KEY: "siri",
  });
  expect(shared.motAlertsKey).toBe("siri");
  expect(readConfig({ MOT_SIRI_API_KEY: "siri", MOT_ALERTS_API_KEY: "own" }).motAlertsKey).toBe(
    "own",
  );
  expect(
    new TransitService(readConfig({ MOT_SIRI_API_KEY: "siri" }), { platforms: null }).alerts,
  ).toBeUndefined();
});
