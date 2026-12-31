import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { CommitProps, NeedsBuildProps } from "./needs-build.test.types.ts";

const SCRIPT = join(import.meta.dir, "..", "needs-build.sh");
const SERVERS = ["mcp-server", "curlbus-relay", "website"];

let repo = "";
let published = "";

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), "needs-build-test-"));
  git(["init", "--quiet"]);
  for (const server of SERVERS) {
    published = commit({ file: `servers/${server}/Dockerfile`, content: "FROM scratch" });
  }
});

afterEach(() => {
  rmSync(repo, { recursive: true, force: true });
});

/** Run git in the test repository; returns what it prints. */
function git(args: string[]): string {
  const identity = ["-c", "user.name=test", "-c", "user.email=test@example.com"];
  const result = Bun.spawnSync(["git", ...identity, "-c", "commit.gpgsign=false", ...args], {
    cwd: repo,
  });
  expect(result.exitCode).toBe(0);
  return result.stdout.toString().trim();
}

/** Commit a file; returns the commit's sha. */
function commit({ file, content }: CommitProps): string {
  mkdirSync(dirname(join(repo, file)), { recursive: true });
  writeFileSync(join(repo, file), content);
  git(["add", "."]);
  git(["commit", "--quiet", "--message", file]);
  return git(["rev-parse", "HEAD"]);
}

/** What needs-build.sh answers for a server whose image was built from `revision`. */
function needsBuild({ server, revision }: NeedsBuildProps): string {
  const result = Bun.spawnSync(["bash", SCRIPT, server, revision], { cwd: repo });
  expect(result.exitCode).toBe(0);
  return result.stdout.toString().trim();
}

/** The servers that must be built since the published commit. */
function toBuild(): string[] {
  return SERVERS.filter((server) => needsBuild({ server, revision: published }) === "true");
}

test("needs-build builds only the server that changed, also some commits later", () => {
  commit({ file: "servers/website/src/index.ts", content: "changed" });
  commit({ file: "README.md", content: "changed" });
  expect(toBuild()).toEqual(["website"]);
});

test("needs-build builds nothing when no server's image changed", () => {
  commit({ file: "deploy/compose.yaml", content: "changed" });
  commit({ file: "packages/lint/src/index.ts", content: "changed" });
  commit({ file: "packages/storybook/src/strip.stories.ts", content: "changed" });
  expect(toBuild()).toEqual([]);
});

test.each(["packages/logger/src/index.ts", "bun.lock", "package.json"])(
  "needs-build builds every server when %s changed",
  (file) => {
    commit({ file, content: "changed" });
    expect(toBuild()).toEqual(SERVERS);
  },
);

test.each(["servers/website/test/website.test.ts", "packages/logger/test/shipper.test.ts"])(
  "needs-build builds nothing when only a test changed: %s",
  (file) => {
    commit({ file, content: "changed" });
    expect(toBuild()).toEqual([]);
  },
);

test("needs-build still builds the server when its code changed along with a test", () => {
  commit({ file: "servers/website/test/website.test.ts", content: "changed" });
  commit({ file: "servers/website/src/page.ts", content: "changed" });
  expect(toBuild()).toEqual(["website"]);
});

test("needs-build builds every server when bunfig.toml changed (it sets how bun install runs)", () => {
  commit({ file: "bunfig.toml", content: "changed" });
  expect(toBuild()).toEqual(SERVERS);
});

test("needs-build builds when the published image's commit is missing or unknown", () => {
  expect(needsBuild({ server: "website", revision: "" })).toBe("true");
  expect(needsBuild({ server: "website", revision: "0".repeat(40) })).toBe("true");
});

test("needs-build builds when the published image is newer than this commit", () => {
  const newer = commit({ file: "README.md", content: "newer" });
  git(["checkout", "--quiet", published]);
  expect(needsBuild({ server: "website", revision: newer })).toBe("true");
});
