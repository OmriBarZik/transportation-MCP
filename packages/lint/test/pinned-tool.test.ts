import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "bun:test";
import { mkdtemp, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { installTool } from "../scripts/pinned-tool.ts";
import type { Server } from "bun";
import type { PinnedTool } from "../scripts/pinned-tool.types.ts";
import type { ToolAtProps } from "./pinned-tool.test.types.ts";

const SCRIPT = "#!/bin/sh\necho hello\n";
const PLATFORM = "linux-x64";

const archive = await new Bun.Archive(
  { "tool-1/README": "read me", "tool-1/tool": SCRIPT },
  { compress: "gzip" },
).bytes();
const FILES: Record<string, string | Uint8Array<ArrayBuffer>> = {
  "/tool": SCRIPT,
  "/tool.tar.gz": archive,
};

let github: Server<undefined>;
let requests = 0;
let folder: string;

beforeAll(() => {
  github = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: (request) => {
      requests += 1;
      const body = FILES[new URL(request.url).pathname];
      return body === undefined ? new Response("none", { status: 404 }) : new Response(body);
    },
  });
});

afterAll(async () => {
  await github.stop(true);
});

beforeEach(async () => {
  requests = 0;
  folder = await mkdtemp(join(tmpdir(), "pinned-tool-"));
});

afterEach(async () => {
  await rm(folder, { recursive: true });
});

/** A tool whose download is this file of the local server, with the right SHA-256 unless given another. */
function toolAt({ file, sha256, pathInArchive }: ToolAtProps): PinnedTool {
  const hash = new Bun.CryptoHasher("sha256").update(FILES[file] ?? "").digest("hex");
  const download = { url: `${github.url.origin}${file}`, sha256: sha256 ?? hash };
  return {
    name: "tool",
    version: "1",
    pathInArchive,
    downloads: {
      "darwin-arm64": download,
      "darwin-x64": download,
      "linux-arm64": download,
      "linux-x64": download,
    },
  };
}

test.each([
  ["a plain executable", { file: "/tool" }],
  ["an archive", { file: "/tool.tar.gz", pathInArchive: "tool-1/tool" }],
])("installTool downloads %s once and makes it executable", async (_name, props) => {
  const tool = toolAt(props);
  const path = await installTool({ tool, folder, platform: PLATFORM });
  expect(await installTool({ tool, folder, platform: PLATFORM })).toBe(path);
  expect(requests).toBe(1);
  expect(await Bun.file(path).text()).toBe(SCRIPT);
  expect((await stat(path)).mode & 0o777).toBe(0o755);
  expect(await readdir(folder)).toEqual(["tool-1-linux-x64"]);
});

test.each([
  ["another SHA-256 than the pinned one", { file: "/tool", sha256: "0".repeat(64) }, "has SHA-256"],
  ["an answer that isn't the file", { file: "/missing" }, "HTTP 404"],
  ["an archive without the tool", { file: "/tool.tar.gz", pathInArchive: "other" }, "no other in"],
])("installTool refuses %s, and keeps nothing", async (_name, props, message) => {
  const install = installTool({ tool: toolAt(props), folder, platform: PLATFORM });
  await expect(install).rejects.toThrow(message);
  expect(await readdir(folder)).toEqual([]);
});

test.each(["win32-x64", "toString"])(
  "installTool names a system it has no download for (%s)",
  async (platform) => {
    const install = installTool({ tool: toolAt({ file: "/tool" }), folder, platform });
    await expect(install).rejects.toThrow(`no pinned download for ${platform}`);
    expect(requests).toBe(0);
  },
);
