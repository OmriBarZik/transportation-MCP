import { afterAll, beforeAll, expect, test } from "bun:test";
import { crc32, deflateRawSync } from "node:zlib";
import { RemoteZip } from "../src/sources/zip-range.ts";
import type { Server } from "bun";

/** Build a small ZIP (deflate) in memory. */
function buildZip(files: Record<string, string>): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.from(content);
    const comp = deflateRawSync(data);
    const nameBuf = Buffer.from(name);
    const crc = crc32(data);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(comp.length, 18);
    lh.writeUInt32LE(data.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    locals.push(lh, nameBuf, comp);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(comp.length, 20);
    ch.writeUInt32LE(data.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt32LE(offset, 42);
    centrals.push(ch, nameBuf);
    offset += 30 + nameBuf.length + comp.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(Object.keys(files).length, 8);
  eocd.writeUInt16LE(Object.keys(files).length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, eocd]);
}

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
