import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ServiceBlockProps } from "./compose.test.types.ts";

// Every variable a server reads must reach its container: in production through
// deploy/compose.yaml, which gets them from Bitwarden (stack.sh), and on your own
// computer through compose.yaml, from .env or the shell. See
// .claude/rules/configuration.md.

const REPO = join(import.meta.dir, "..", "..");
const PRODUCTION = readFileSync(join(REPO, "deploy", "compose.yaml"), "utf8");
const LOCAL = readFileSync(join(REPO, "compose.yaml"), "utf8");

/** Variables fixed by the image or the compose network, never set by hand. */
const FIXED = new Set([
  "HOST",
  "PORT",
  "RELAY_HOST",
  "RELAY_PORT",
  "CURLBUS_RELAY_URL",
  "LOG_FORMAT",
]);

/** The block of a service in a compose file: its lines up to the next service. */
function serviceBlock({ compose, service }: ServiceBlockProps): string {
  const start = compose.indexOf(`\n  ${service}:\n`);
  expect(start).toBeGreaterThan(-1);
  const rest = compose.slice(start + 1);
  const next = rest.slice(1).search(/\n {0,2}[a-z][a-z-]*:\n/);
  return next === -1 ? rest : rest.slice(0, next + 1);
}

/** Names of the variables declared in a server's config schema. */
function declaredVariables(server: string): string[] {
  const source = readFileSync(join(REPO, "servers", server, "src", "config.ts"), "utf8");
  return [...source.matchAll(/^ {2}"?([A-Z][A-Z0-9_]*)\??"?:/gm)].map((match) => match[1] ?? "");
}

test.each(
  (["production", "local"] as const).flatMap((where) =>
    ["mcp-server", "curlbus-relay", "website"].map((server) => [where, server] as const),
  ),
)("%s compose passes %s every variable it reads", (where, server) => {
  const block = serviceBlock({
    compose: where === "production" ? PRODUCTION : LOCAL,
    service: server,
  });
  const names = declaredVariables(server);
  expect(names).toContain("LOG_LEVEL");
  const missing = names.filter(
    (name) => !FIXED.has(name) && !block.includes(`\n      ${name}: \${${name}:-`),
  );
  expect(missing).toEqual([]);
});

test("production compose reads no env file", () => {
  expect(PRODUCTION).not.toMatch(/^\s*env_file:/m);
});

test("production compose gives the MCP server a safe ALLOWED_HOSTS when none is set", () => {
  expect(serviceBlock({ compose: PRODUCTION, service: "mcp-server" })).toContain(
    "ALLOWED_HOSTS: ${ALLOWED_HOSTS:-localhost,127.0.0.1}",
  );
});

test("production compose lets the website reach neither the MCP server nor the relay", () => {
  const website = serviceBlock({ compose: PRODUCTION, service: "website" });
  expect(website).toContain("networks: [web]");
  expect(website).not.toMatch(/^\s*ports:/m);
});

test("production compose gives the website a public MCP address when none is set", () => {
  const website = serviceBlock({ compose: PRODUCTION, service: "website" });
  expect(website).toMatch(/PUBLIC_MCP_URL: \$\{PUBLIC_MCP_URL:-https:\/\/[^}]+\/mcp\}/);
});
