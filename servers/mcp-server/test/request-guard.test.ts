import { expect, test } from "bun:test";
import { readConfig } from "../src/config.ts";
import {
  ConcurrencyLimit,
  MAX_MCP_BODY_BYTES,
  guardBodySize,
  guardRequest,
  redirectBrowser,
} from "../src/request-guard.ts";

function request(headers: Record<string, string>): Request {
  return new Request("http://127.0.0.1:3000/mcp", { method: "POST", headers });
}

const open = { allowedHosts: [], allowedOrigins: [] };

test("allows MCP clients (no Origin) on any host by default", () => {
  expect(
    guardRequest({ request: request({ host: "anything.example:3000" }), allowed: open }),
  ).toBeUndefined();
});

test("refuses any browser Origin unless allowed", async () => {
  const refused = guardRequest({
    request: request({ origin: "https://evil.example" }),
    allowed: open,
  });
  expect(refused?.status).toBe(403);
  expect(await refused?.text()).toContain("origin not allowed: https://evil.example");
  const allowed = { allowedHosts: [], allowedOrigins: ["https://inspector.example"] };
  expect(
    guardRequest({ request: request({ origin: "https://Inspector.example" }), allowed }),
  ).toBeUndefined();
});

test("checks the Host header, ignoring port and case, when hosts are configured", () => {
  const options = { allowedHosts: ["localhost", "mcp.example.com", "[::1]"], allowedOrigins: [] };
  expect(
    guardRequest({ request: request({ host: "MCP.example.com" }), allowed: options }),
  ).toBeUndefined();
  expect(
    guardRequest({ request: request({ host: "localhost:3000" }), allowed: options }),
  ).toBeUndefined();
  expect(
    guardRequest({ request: request({ host: "[::1]:3000" }), allowed: options }),
  ).toBeUndefined();
  expect(
    guardRequest({ request: request({ host: "rebound.attacker.example" }), allowed: options })
      ?.status,
  ).toBe(403);
});

test("readConfig parses ALLOWED_HOSTS and ALLOWED_ORIGINS as trimmed lowercase lists", () => {
  const config = readConfig({
    ALLOWED_HOSTS: " Localhost, mcp.Example.com ,",
    ALLOWED_ORIGINS: "",
  });
  expect(config.allowedHosts).toEqual(["localhost", "mcp.example.com"]);
  expect(config.allowedOrigins).toEqual([]);
});

test("guardBodySize refuses a declared body over the cap with 413", () => {
  const small = new Request("http://127.0.0.1:3000/mcp", { method: "POST", body: "{}" });
  expect(guardBodySize(small)).toBeUndefined();
  const large = request({ "content-length": String(MAX_MCP_BODY_BYTES + 1) });
  expect(guardBodySize(large)?.status).toBe(413);
});

test("ConcurrencyLimit answers 503 past the cap and frees slots when requests finish", async () => {
  const limit = new ConcurrencyLimit(1);
  const { promise: held, resolve: release } = Promise.withResolvers<void>();
  const first = limit.run(async () => {
    await held;
    return new Response("ok");
  });
  const second = await limit.run(async () => await Promise.resolve(new Response("ok")));
  expect(second.status).toBe(503);
  release();
  expect((await first).status).toBe(200);
  const third = await limit.run(async () => await Promise.resolve(new Response("ok")));
  expect(third.status).toBe(200);
});

test("redirectBrowser sends a browser to the website and leaves MCP clients alone", () => {
  const url = "https://transit.example.org/mcp";
  const page = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8";
  const redirect = redirectBrowser(new Request(url, { headers: { accept: page } }));
  expect(redirect?.status).toBe(302);
  expect(redirect?.headers.get("location")).toBe("/");
  expect(redirect?.headers.get("cache-control")).toBe("no-store");
  const clients = ["text/event-stream", "application/json, text/event-stream", "*/*"];
  expect(
    clients.map((accept) => redirectBrowser(new Request(url, { headers: { accept } }))),
  ).toEqual(clients.map(() => undefined));
  expect(redirectBrowser(new Request(url))).toBeUndefined();
  expect(
    redirectBrowser(new Request(url, { method: "POST", headers: { accept: page } })),
  ).toBeUndefined();
});
