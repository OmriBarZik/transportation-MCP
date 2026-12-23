import { Database } from "bun:sqlite";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "bun:test";
import { PlatformStore } from "../src/sources/platform-store.ts";

/** A fresh temporary directory. */
function tempDir(): string {
  return mkdtempSync(join(tmpdir(), "platforms-"));
}

test("PlatformStore stays idle without a live source and no earlier database", () => {
  const path = join(tempDir(), "platforms.sqlite");
  expect(PlatformStore.open({ path, create: false })).toBeUndefined();
  expect(existsSync(path)).toBe(false);
});

test("PlatformStore keeps learned platforms across restarts and counts changes", () => {
  const path = join(tempDir(), "data", "platforms.sqlite");
  const store = PlatformStore.open({ path, create: true });
  if (!store) {
    throw new Error("expected a store");
  }
  store.record({ train: "406", stopCode: "17038", platform: "3" });
  store.record({ train: "406", stopCode: "17038", platform: "3" });
  expect(store.version).toBe(1);
  store.record({ train: "406", stopCode: "17038", platform: "4" });
  store.record({ train: "21", stopCode: "17016", platform: "2" });
  expect(store.version).toBe(3);
  store.close();

  // Without a live source, a database learned earlier is still opened and read.
  const reopened = PlatformStore.open({ path, create: false });
  expect(reopened?.lookup({ train: "406", stopCode: "17038" })).toBe("4");
  expect(reopened?.lookup({ train: "21", stopCode: "17016" })).toBe("2");
  expect(reopened?.lookup({ train: "21", stopCode: "17038" })).toBeUndefined();
  expect(reopened?.size).toBe(2);
  reopened?.close();
});

test("PlatformStore backs up a consistent copy and uploads it to an S3-compatible bucket", async () => {
  const dir = tempDir();
  const store = PlatformStore.open({
    path: join(dir, "platforms.sqlite"),
    backupPath: join(dir, "platforms.backup.sqlite"),
    create: true,
  });
  if (!store) {
    throw new Error("expected a store");
  }
  store.record({ train: "406", stopCode: "17038", platform: "3" });
  const uploads: { method: string; path: string; size: number }[] = [];
  const bucket = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: async (request) => {
      const body = await request.arrayBuffer();
      uploads.push({
        method: request.method,
        path: new URL(request.url).pathname,
        size: body.byteLength,
      });
      return new Response(null, { status: 200, headers: { ETag: '"1"' } });
    },
  });
  try {
    const file = await store.backup({
      target: {
        endpoint: bucket.url.href,
        bucket: "transit-backups",
        accessKeyId: "test-key",
        secretAccessKey: "test-secret",
        region: "auto",
      },
      now: new Date("2026-12-20T03:00:00Z"),
    });
    const copy = new Database(file, { readonly: true });
    const rows = copy.query("SELECT train, stop_code, platform FROM train_platforms").all();
    copy.close();
    expect(rows).toEqual([{ train: "406", stop_code: "17038", platform: "3" }]);
    expect(uploads.map((upload) => upload.method)).toEqual(["PUT", "PUT"]);
    expect(uploads[0]?.path).toEndWith("/transit-backups/platforms/platforms-2026-12-20.sqlite");
    expect(uploads[1]?.path).toEndWith("/transit-backups/platforms/latest.sqlite");
    expect(uploads[0]?.size).toBe(Bun.file(file).size);
  } finally {
    await bucket.stop(true);
    store.close();
  }
});
