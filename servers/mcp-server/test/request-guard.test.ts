import { expect, test } from "bun:test";
import { readConfig } from "../src/config.ts";
import { guardRequest } from "../src/request-guard.ts";

function request(headers: Record<string, string>): Request {
  return new Request("http://127.0.0.1:3000/mcp", { method: "POST", headers });
}

const open = { allowedHosts: [], allowedOrigins: [] };

test("allows MCP clients (no Origin) on any host by default", () => {
  expect(guardRequest(request({ host: "anything.example:3000" }), open)).toBeUndefined();
});

test("refuses any browser Origin unless allowed", async () => {
  const refused = guardRequest(request({ origin: "https://evil.example" }), open);
  expect(refused?.status).toBe(403);
  expect(await refused?.text()).toContain("origin not allowed: https://evil.example");
  const allowed = { allowedHosts: [], allowedOrigins: ["https://inspector.example"] };
  expect(guardRequest(request({ origin: "https://Inspector.example" }), allowed)).toBeUndefined();
});

test("checks the Host header, ignoring port and case, when hosts are configured", () => {
  const options = { allowedHosts: ["localhost", "mcp.example.com", "[::1]"], allowedOrigins: [] };
  expect(guardRequest(request({ host: "MCP.example.com" }), options)).toBeUndefined();
  expect(guardRequest(request({ host: "localhost:3000" }), options)).toBeUndefined();
  expect(guardRequest(request({ host: "[::1]:3000" }), options)).toBeUndefined();
  expect(guardRequest(request({ host: "rebound.attacker.example" }), options)?.status).toBe(403);
});

test("readConfig parses ALLOWED_HOSTS and ALLOWED_ORIGINS as trimmed lowercase lists", () => {
  const config = readConfig({
    ALLOWED_HOSTS: " Localhost, mcp.Example.com ,",
    ALLOWED_ORIGINS: "",
  });
  expect(config.allowedHosts).toEqual(["localhost", "mcp.example.com"]);
  expect(config.allowedOrigins).toEqual([]);
});
