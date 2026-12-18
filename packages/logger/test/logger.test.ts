import { expect, test } from "bun:test";
import { createLogger, isLogLevel } from "../src/index.ts";
import type { LogSink } from "../src/index.ts";

/** A sink that records every line by level. */
function recordingSink(): { sink: LogSink; lines: { level: string; line: string }[] } {
  const lines: { level: string; line: string }[] = [];
  const record = (level: string) => (line: string) => {
    lines.push({ level, line });
  };
  return {
    lines,
    sink: {
      debug: record("debug"),
      info: record("info"),
      warn: record("warn"),
      error: record("error"),
    },
  };
}

const FIXED_TIME = new Date("2026-12-18T12:00:00.000Z");

test("logger drops lines below its level", () => {
  const { sink, lines } = recordingSink();
  const logger = createLogger({ scope: "test", level: "warn", sink });
  logger.debug("hidden");
  logger.info("hidden");
  logger.warn("shown");
  logger.error("shown too");
  expect(lines.map((entry) => entry.level)).toEqual(["warn", "error"]);
  expect(logger.isEnabled("info")).toBe(false);
});

test("logger writes JSON lines with fields and serialized errors", () => {
  const { sink, lines } = recordingSink();
  const logger = createLogger({ scope: "relay", format: "json", sink, now: () => FIXED_TIME });
  logger.error("upstream failed", { stop: "21472", error: new Error("boom") });
  const parsed: unknown = JSON.parse(lines[0]?.line ?? "");
  expect(parsed).toMatchObject({
    time: "2026-12-18T12:00:00.000Z",
    level: "error",
    scope: "relay",
    msg: "upstream failed",
    stop: "21472",
    error: { name: "Error", message: "boom" },
  });
});

test("logger writes pretty lines", () => {
  const { sink, lines } = recordingSink();
  const logger = createLogger({ scope: "mcp", sink, now: () => FIXED_TIME });
  logger.info("ready", { port: 3000 });
  expect(lines[0]?.line).toBe('2026-12-18T12:00:00.000Z INFO  [mcp] ready {"port":3000}');
});

test("child loggers extend the scope and inherit fields", () => {
  const { sink, lines } = recordingSink();
  const logger = createLogger({ scope: "mcp", format: "json", sink, fields: { pid: 1 } });
  logger.child("gtfs", { feed: "mot" }).info("loaded");
  expect(JSON.parse(lines[0]?.line ?? "")).toMatchObject({
    scope: "mcp:gtfs",
    pid: 1,
    feed: "mot",
  });
});

test("isLogLevel recognises level names only", () => {
  expect(isLogLevel("debug")).toBe(true);
  expect(isLogLevel("verbose")).toBe(false);
});
