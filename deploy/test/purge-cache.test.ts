import { afterEach, beforeEach, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Interactions } from "../../servers/website/src/interactions.ts";
import { SentBytes } from "../../servers/website/src/sent-bytes.ts";
import { Website } from "../../servers/website/src/website.ts";
import type { Server } from "bun";
import type { PurgeRequest, PurgeResult } from "./purge-cache.test.types.ts";

// deploy/purge-cache.sh against a local server in place of Cloudflare's API.

const SCRIPT = join(import.meta.dir, "..", "purge-cache.sh");
const ZONE = "0123456789abcdef0123456789abcdef";

let cloudflare: Server<undefined>;
let received: PurgeRequest[] = [];
let reply: () => Response;

beforeEach(() => {
  received = [];
  reply = () => Response.json({ success: true, errors: [], result: { id: ZONE } });
  cloudflare = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: async (request) => {
      received.push({
        path: new URL(request.url).pathname,
        authorization: request.headers.get("authorization"),
        body: await request.text(),
      });
      return reply();
    },
  });
});

afterEach(async () => {
  await cloudflare.stop(true);
});

/** Run the script with these settings (in the background, so the fake API can answer). */
async function purge(settings: Record<string, string>): Promise<PurgeResult> {
  const child = Bun.spawn(["bash", SCRIPT], {
    env: {
      PATH: process.env.PATH,
      CLOUDFLARE_API: `${cloudflare.url.origin}/client/v4`,
      ...settings,
    },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { code, output: stdout + stderr };
}

const SETTINGS = {
  CLOUDFLARE_ZONE_ID: ZONE,
  WEBSITE_HOSTS: "transit.example.org, Transit.Example.NET",
  CLOUDFLARE_CACHE_PURGE_TOKEN: "purge-token",
};

test("purge-cache purges every page of every website hostname, and nothing else", async () => {
  const result = await purge(SETTINGS);
  expect(result.code).toBe(0);
  expect(received).toHaveLength(1);
  expect(received[0]?.path).toBe(`/client/v4/zones/${ZONE}/purge_cache`);
  expect(received[0]?.authorization).toBe("Bearer purge-token");
  expect(JSON.parse(received[0]?.body ?? "{}")).toEqual({
    files: ["transit.example.org", "transit.example.net"].flatMap((host) =>
      ["/", "/en", "/privacy", "/en/privacy", "/accessibility", "/en/accessibility"].map(
        (path) => `https://${host}${path}`,
      ),
    ),
  });
  expect(result.output).not.toContain("purge-token");
});

test("purge-cache skips with a warning, and succeeds, until it is set up", async () => {
  for (const missing of Object.keys(SETTINGS)) {
    const result = await purge({ ...SETTINGS, [missing]: "" });
    expect(result.code).toBe(0);
    expect(result.output).toContain("::warning");
  }
  expect(received).toHaveLength(0);
});

test("purge-cache warns, without failing the deploy, when Cloudflare refuses", async () => {
  reply = () =>
    Response.json({ success: false, errors: [{ code: 10000, message: "Authentication error" }] });
  const result = await purge(SETTINGS);
  expect(result.code).toBe(0);
  expect(result.output).toContain("Cloudflare refused the purge");
});

test("purge-cache refuses settings that aren't a zone ID or hostnames", async () => {
  expect((await purge({ ...SETTINGS, CLOUDFLARE_ZONE_ID: "../zones" })).output).toContain(
    "not a zone ID",
  );
  expect((await purge({ ...SETTINGS, WEBSITE_HOSTS: "evil.example/x?" })).output).toContain(
    "isn't a hostname",
  );
  expect(received).toHaveLength(0);
});

test("purge-cache purges exactly the pages the website serves", () => {
  const script = readFileSync(SCRIPT, "utf8");
  const listed = /^readonly PAGE_PATHS=\(([^)]*)\)$/m.exec(script)?.[1]?.split(" ") ?? [];
  const counter = { add: () => undefined, addAmount: () => undefined };
  const routes = new Website({
    mcpUrl: "https://transit.example.org/mcp",
    interactions: new Interactions({ counter }),
    sent: new SentBytes({ counter }),
    guard: { blocks: () => false },
  }).routes();
  const pages = Object.keys(routes).filter(
    (path) => !path.includes(":") && !path.includes(".") && !path.startsWith("/internal"),
  );
  expect(listed.toSorted()).toEqual(pages.toSorted());
});
