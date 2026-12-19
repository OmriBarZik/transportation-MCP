import { afterAll, beforeAll, expect, test } from "bun:test";
import { RemoteZip } from "../src/sources/zip-range.ts";
import { buildZip } from "./fixtures/zip.ts";
import type { Server } from "bun";

const files = {
  "agency.txt": "agency_id\n1\n",
  "stops.txt": "x".repeat(100_000),
  "routes.txt": "r",
};
const zip = buildZip(files);
let server: Server<undefined>;
let url: string;
const ranges: string[] = [];

/** Serve the in-memory ZIP with HEAD and single `Range: bytes=a-b` support, like the MOT server. */
function serveZip(request: Request): Response {
  if (request.method === "HEAD") {
    return new Response(null, {
      headers: {
        "Content-Length": String(zip.length),
        "Last-Modified": "Mon, 14 Dec 2026 17:31:42 GMT",
      },
    });
  }
  const range = request.headers.get("range") ?? "";
  const match = /bytes=(\d+)-(\d+)/.exec(range);
  if (!match) {
    return new Response(zip);
  }
  ranges.push(range);
  const start = Number(match[1]);
  const end = Math.min(Number(match[2]), zip.length - 1);
  return new Response(zip.subarray(start, end + 1), {
    status: 206,
    headers: { "Content-Range": `bytes ${start}-${end}/${zip.length}` },
  });
}

beforeAll(() => {
  server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: serveZip });
  url = new URL("/f.zip", server.url).href;
});

afterAll(async () => {
  await server.stop(true);
});

test("RemoteZip lists entries and extracts individual files via range requests", async () => {
  const remoteZip = new RemoteZip(url);
  const names = (await remoteZip.list()).map((entry) => entry.name);
  expect(names).toEqual(["agency.txt", "stops.txt", "routes.txt"]);
  expect((await remoteZip.read("agency.txt")).toString()).toBe(files["agency.txt"]);
  expect((await remoteZip.read("routes.txt")).toString()).toBe("r");
  expect(remoteZip.lastModified).toBe("2026-12-14T17:31:42.000Z");
  expect(ranges.length > 0).toBeTruthy();
});
