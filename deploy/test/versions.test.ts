import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// One Bun version everywhere: CI and local runs use .bun-version, the images
// build with oven/bun. Dependabot raises the image tag but not .bun-version.

const REPO = join(import.meta.dir, "..", "..");
const SERVERS = ["mcp-server", "curlbus-relay", "website"];

/** The oven/bun tag a server's Dockerfile builds with. */
function bunImageTag(server: string): string | undefined {
  const dockerfile = readFileSync(join(REPO, "servers", server, "Dockerfile"), "utf8");
  return /^FROM oven\/bun:([^@\s]+)@sha256:[0-9a-f]{64}\b/m.exec(dockerfile)?.[1];
}

test("versions: every Dockerfile builds with the Bun in .bun-version (raise both together), pinned by digest", () => {
  const version = readFileSync(join(REPO, ".bun-version"), "utf8").trim();
  for (const server of SERVERS) {
    expect({ server, bun: bunImageTag(server) }).toEqual({ server, bun: version });
  }
});
