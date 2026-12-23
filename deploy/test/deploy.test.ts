import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CommandProps } from "./deploy.test.types.ts";

// deploy/deploy.sh with a fake stack.sh that records the image tags it gets, and
// a fake `docker` whose images carry the commit they were built from.

const SCRIPT = join(import.meta.dir, "..", "deploy.sh");
const COMMIT = "c".repeat(40);
const EARLIER = "a".repeat(40);

let app = "";
let bin = "";

beforeEach(() => {
  app = mkdtempSync(join(tmpdir(), "deploy-test-"));
  bin = join(app, "bin");
  mkdirSync(bin);
  mkdirSync(join(app, "repo", "deploy"), { recursive: true });
  writeFileSync(join(app, "repo", "deploy", "transit.service"), "");
  writeFileSync(
    join(app, "repo", "deploy", "stack.sh"),
    `echo "$1 $CURLBUS_RELAY_TAG $MCP_SERVER_TAG $WEBSITE_TAG" >>"${app}/stack.log"\n`,
  );
  command({ name: "git", script: `echo ${COMMIT}` });
  command({ name: "systemctl", script: "exit 0" });
  command({
    name: "docker",
    script: [
      `echo "$*" >>"${app}/docker.log"`,
      `[[ "$1 $2" == "image inspect" ]] || exit 0`,
      `ref="\${*: -1}"; image="\${ref##*/}"; cat "${app}/built-\${image%%:*}"`,
    ].join("\n"),
  });
});

afterEach(() => {
  rmSync(app, { recursive: true, force: true });
});

/** Put an executable bash script on the PATH. */
function command({ name, script }: CommandProps): void {
  writeFileSync(join(bin, name), `#!/usr/bin/env bash\n${script}\n`);
  chmodSync(join(bin, name), 0o755);
}

/** Set the commit label of each server's image, then deploy COMMIT. */
function deploy(revisions: Record<string, string>): void {
  for (const [server, revision] of Object.entries(revisions)) {
    writeFileSync(join(app, `built-${server}`), `${revision}\n`);
  }
  const result = Bun.spawnSync(["bash", SCRIPT, COMMIT], {
    env: { PATH: `${bin}:${process.env.PATH}`, HOME: app, TRANSIT_APP_DIR: app },
  });
  expect(result.stderr.toString()).toBe("");
  expect(result.exitCode).toBe(0);
}

test("deploy keeps the tag of servers whose image was built from an earlier commit", () => {
  deploy({ "curlbus-relay": EARLIER, "mcp-server": EARLIER, website: COMMIT });

  expect(readFileSync(join(app, "stack.log"), "utf8").trim().split("\n")).toEqual([
    "pull sha-ccccccc sha-ccccccc sha-ccccccc",
    "rollout sha-aaaaaaa sha-aaaaaaa sha-ccccccc",
    "up sha-aaaaaaa sha-aaaaaaa sha-ccccccc",
  ]);
  const image = "ghcr.io/omribarzik/transportation-mcp/mcp-server";
  expect(readFileSync(join(app, "docker.log"), "utf8")).toContain(
    `tag ${image}:sha-ccccccc ${image}:sha-aaaaaaa\n`,
  );
  expect(readFileSync(join(app, ".env"), "utf8")).toBe(
    "IMAGE_TAG=sha-ccccccc\nCURLBUS_RELAY_TAG=sha-aaaaaaa\nMCP_SERVER_TAG=sha-aaaaaaa\nWEBSITE_TAG=sha-ccccccc\n",
  );
});

test("deploy uses the deployed commit's tag for an image without a commit label", () => {
  deploy({ "curlbus-relay": "", "mcp-server": "<no value>", website: "" });
  expect(readFileSync(join(app, ".env"), "utf8")).not.toContain("sha-aaaaaaa");
  expect(readFileSync(join(app, "stack.log"), "utf8")).toEndWith(
    "up sha-ccccccc sha-ccccccc sha-ccccccc\n",
  );
});
