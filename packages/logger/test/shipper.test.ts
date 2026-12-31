import { afterEach, beforeEach, expect, test } from "bun:test";
import { createLogShipper, createLogger, scrubText } from "../src/index.ts";
import type { CreateLogShipperProps, LogShipper } from "../src/index.ts";
import type { Server } from "bun";
import type { OtlpLogRecord, OtlpLogsBody, Received } from "./shipper.test.types.ts";

let grafana: Server<undefined>;
let received: Received[] = [];
let reply: () => Response;
let shipper: LogShipper | undefined;
let local: string[] = [];
let printed: string[] = [];

beforeEach(() => {
  received = [];
  local = [];
  printed = [];
  reply = () => Response.json({});
  grafana = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: async (request) => {
      received.push({
        path: new URL(request.url).pathname,
        authorization: request.headers.get("authorization"),
        body: Buffer.from(Bun.gunzipSync(await request.arrayBuffer())).toString(),
      });
      return reply();
    },
  });
});

afterEach(async () => {
  await shipper?.stop();
  shipper = undefined;
  await grafana.stop(true);
});

/** Keep a line the shipper reported about itself. */
function keepLocal(line: string): void {
  local.push(line);
}

/** Keep a line the server's logger printed. */
function keepPrinted(line: string): void {
  printed.push(line);
}

/** A shipper that sends to the fake Grafana. */
function make(options: Partial<CreateLogShipperProps> = {}): LogShipper {
  shipper = createLogShipper({
    service: "test-server",
    version: "1.2.3",
    target: { url: `${grafana.url.origin}/otlp/`, instanceId: "42", token: "secret-token" },
    logger: createLogger({
      scope: "test:logs",
      sink: { debug: keepLocal, info: keepLocal, warn: keepLocal, error: keepLocal },
    }),
    intervalMs: 60_000,
    ...options,
  });
  return shipper;
}

/** A logger that prints to `printed` and ships through `logs`. */
function loggerWith(logs: LogShipper) {
  return createLogger({
    scope: "test-server",
    level: "debug",
    format: "json",
    shipper: logs,
    sink: { debug: keepPrinted, info: keepPrinted, warn: keepPrinted, error: keepPrinted },
  });
}

/** True for an OTLP logs request body (as far as these tests look into it). */
function isOtlpLogsBody(value: unknown): value is OtlpLogsBody {
  return typeof value === "object" && value !== null && "resourceLogs" in value;
}

/** The log records of a request. */
function recordsIn(index: number): OtlpLogRecord[] {
  const body: unknown = JSON.parse(received.at(index)?.body ?? "{}");
  if (!isOtlpLogsBody(body)) {
    throw new Error("not an OTLP logs request");
  }
  return body.resourceLogs[0]?.scopeLogs[0]?.logRecords ?? [];
}

/** A record's attributes as a plain object. */
function attributesOf(record: OtlpLogRecord | undefined): Record<string, unknown> {
  return Object.fromEntries(
    (record?.attributes ?? []).map((attribute) => [
      attribute.key,
      Object.values(attribute.value)[0],
    ]),
  );
}

/** Wait until Grafana has received this many requests. */
async function requests(count: number): Promise<void> {
  const deadline = Date.now() + 2000;
  while (received.length < count) {
    if (Date.now() > deadline) {
      throw new Error(`only ${received.length} of ${count} requests arrived`);
    }
    await Bun.sleep(5);
  }
}

test("log shipper sends info, warning and error lines to Loki over OTLP, never debug", async () => {
  const logs = make();
  logs.start();
  const logger = loggerWith(logs);
  logger.debug("cache hit", { stop: "21472" });
  logger.info("listening", { port: 3000 });
  logger.warn("upstream slow", { ms: 812.5 });
  logger.child("gtfs").error("download failed", { retry: true });
  await logs.stop();

  expect(printed).toHaveLength(4);
  expect(received).toHaveLength(1);
  expect(received[0]?.path).toBe("/otlp/v1/logs");
  expect(received[0]?.authorization).toBe(`Basic ${btoa("42:secret-token")}`);
  expect(received[0]?.body).toContain(
    '{"key":"service.name","value":{"stringValue":"test-server"}}',
  );
  const records = recordsIn(0);
  expect(records.map((record) => [record.severityText, record.body.stringValue])).toEqual([
    ["INFO", "listening"],
    ["WARN", "upstream slow"],
    ["ERROR", "download failed"],
  ]);
  expect(records.map((record) => record.severityNumber)).toEqual([9, 13, 17]);
  expect(attributesOf(records[0])).toEqual({ scope: "test-server", port: "3000" });
  expect(attributesOf(records[1])).toEqual({ scope: "test-server", ms: 812.5 });
  expect(attributesOf(records[2])).toEqual({ scope: "test-server:gtfs", retry: true });
});

test("log shipper never sends a visitor's details or a secret, at any depth", async () => {
  const logs = make();
  logs.start();
  const logger = loggerWith(logs);
  logger.warn("refused request from 203.0.113.7", {
    ip: "203.0.113.7",
    query: "תחנה מרכזית",
    args: { stop: "21472" },
    Authorization: "Basic abc",
    request: { headers: { cookie: "a=b" }, path: "/mcp", api_key: "k" },
    upstream: "https://moran.mot.gov.il/siri?Key=SECRET&stop=1 failed",
    note: "x".repeat(5000),
  });
  await logs.stop();

  // The container's own output keeps the line as it was.
  expect(printed[0]).toContain("203.0.113.7");
  const record = recordsIn(0)[0];
  expect(record?.body.stringValue).toBe("refused request from [ip]");
  const attributes = attributesOf(record);
  expect(Object.keys(attributes).toSorted()).toEqual(["note", "request", "scope", "upstream"]);
  expect(attributes.request).toBe('{"path":"/mcp"}');
  expect(attributes.upstream).toBe("https://moran.mot.gov.il/siri?[removed] failed");
  expect(String(attributes.note).length).toBeLessThan(2100);
  // Not the whole request: its random instance id has an "abc" in it now and then.
  const sent = JSON.stringify(
    recordsIn(0).map(({ body, attributes: fields }) => ({ body, attributes: fields })),
  );
  expect(sent).not.toMatch(/203\.0\.113\.7|SECRET|תחנה|21472|abc|a=b/);
});

test("scrubText removes query strings and IPv4 addresses, and keeps the rest", () => {
  expect(scrubText("GET https://example.org/a/b?x=1#top from 10.0.0.12:443")).toBe(
    "GET https://example.org/a/b?[removed]#top from [ip]:443",
  );
  expect(scrubText("version 1.2.3, 999.1.1.1, timetable 2026-12-24 10:00")).toBe(
    "version 1.2.3, 999.1.1.1, timetable 2026-12-24 10:00",
  );
});

test("log shipper keeps a bounded buffer while Grafana is down, and says how many lines it dropped", async () => {
  reply = () => new Response("down", { status: 503 });
  const logs = make({ maxBuffered: 3, intervalMs: 10 });
  logs.start();
  const logger = loggerWith(logs);
  logger.info("one");
  await requests(1);
  logger.info("two");
  logger.info("three");
  logger.info("four");
  logger.info("five");
  reply = () => Response.json({});
  await logs.stop();

  const sent = recordsIn(-1).map((record) => record.body.stringValue);
  expect(sent).toEqual([
    "three",
    "four",
    "five",
    "log lines dropped while Grafana could not be reached",
  ]);
  expect(attributesOf(recordsIn(-1).at(-1))).toMatchObject({ dropped: "2" });
  expect(local.filter((line) => line.includes("failed; still trying"))).toHaveLength(1);
  expect(local.filter((line) => line.includes("works again"))).toHaveLength(1);
  expect([...local, ...printed].join("\n")).not.toContain("secret-token");
});

test("log shipper never sends its credentials on to a redirect", async () => {
  reply = () => Response.redirect(`${grafana.url.origin}/elsewhere`, 307);
  const logs = make();
  logs.start();
  loggerWith(logs).error("boom");
  await logs.stop();
  expect(received.map((request) => request.path)).not.toContain("/elsewhere");
  expect(local.join("\n")).toContain("failed; still trying");
});

test("log shipper keeps and sends nothing without a target", async () => {
  const logs = make({ target: undefined });
  logs.start();
  loggerWith(logs).error("boom");
  await logs.stop();
  expect(received).toHaveLength(0);
  expect(local.join("\n")).toContain("logs stay local");
});

test("log shipper keeps only the message of a line with very large fields", async () => {
  const logs = make();
  logs.start();
  const many = Object.fromEntries(
    Array.from({ length: 10 }, (_unused, index) => [`part${index}`, "y".repeat(1500)]),
  );
  loggerWith(logs).error("huge", many);
  await logs.stop();
  expect(attributesOf(recordsIn(0)[0])).toEqual({
    scope: "test-server",
    fields: "[too long, left out]",
  });
});
