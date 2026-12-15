import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, Server } from "node:http";
import { deflateRawSync, crc32 } from "node:zlib";
import { AddressInfo } from "node:net";
import { RemoteZip } from "../src/sources/zip-range.js";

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
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(data.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    locals.push(lh, nameBuf, comp);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(data.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28); ch.writeUInt32LE(offset, 42);
    centrals.push(ch, nameBuf);
    offset += 30 + nameBuf.length + comp.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(Object.keys(files).length, 8); eocd.writeUInt16LE(Object.keys(files).length, 10);
  eocd.writeUInt32LE(cd.length, 12); eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, eocd]);
}

describe("RemoteZip", () => {
  const files = { "agency.txt": "agency_id\n1\n", "stops.txt": "x".repeat(100_000), "routes.txt": "r" };
  const zip = buildZip(files);
  let server: Server;
  let url: string;
  const ranges: string[] = [];

  beforeAll(async () => {
    server = createServer((req, res) => {
      if (req.method === "HEAD") {
        res.writeHead(200, { "Content-Length": zip.length, "Last-Modified": "Mon, 14 Dec 2026 17:31:42 GMT" }).end();
        return;
      }
      const m = /bytes=(\d+)-(\d+)/.exec(req.headers.range ?? "");
      if (!m) { res.writeHead(200).end(zip); return; }
      ranges.push(req.headers.range!);
      const start = +m[1], end = Math.min(+m[2], zip.length - 1);
      res.writeHead(206, { "Content-Range": `bytes ${start}-${end}/${zip.length}` }).end(zip.subarray(start, end + 1));
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/f.zip`;
  });
  afterAll(() => server.close());

  it("lists entries and extracts individual files via range requests", async () => {
    const z = new RemoteZip(url);
    expect((await z.list()).map((e) => e.name)).toEqual(["agency.txt", "stops.txt", "routes.txt"]);
    expect((await z.read("agency.txt")).toString()).toBe(files["agency.txt"]);
    expect((await z.read("routes.txt")).toString()).toBe("r");
    expect(z.lastModified).toBe("2026-12-14T17:31:42.000Z");
    expect(ranges.length).toBeGreaterThan(0);
  });
});
