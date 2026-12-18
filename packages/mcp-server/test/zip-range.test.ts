import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, before, describe, it } from "node:test";
import { crc32, deflateRawSync } from "node:zlib";
import { RemoteZip } from "../src/sources/zip-range.ts";
import type { Server } from "node:http";

/** Port of a listening server (throws if it is not listening on TCP). */
function listeningPort(server: Server): number {
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("server is not listening on a TCP port");
  }
  return address.port;
}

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

describe("RemoteZip", () => {
  const files = {
    "agency.txt": "agency_id\n1\n",
    "stops.txt": "x".repeat(100_000),
    "routes.txt": "r",
  };
  const zip = buildZip(files);
  let server: Server;
  let url: string;
  const ranges: string[] = [];

  before(async () => {
    server = createServer((request, response) => {
      if (request.method === "HEAD") {
        response
          .writeHead(200, {
            "Content-Length": zip.length,
            "Last-Modified": "Mon, 14 Dec 2026 17:31:42 GMT",
          })
          .end();
        return;
      }
      const range = request.headers.range ?? "";
      const match = /bytes=(\d+)-(\d+)/.exec(range);
      if (!match) {
        response.writeHead(200).end(zip);
        return;
      }
      ranges.push(range);
      const start = Number(match[1]);
      const end = Math.min(Number(match[2]), zip.length - 1);
      response
        .writeHead(206, { "Content-Range": `bytes ${start}-${end}/${zip.length}` })
        .end(zip.subarray(start, end + 1));
    });
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", resolve);
    });
    url = `http://127.0.0.1:${listeningPort(server)}/f.zip`;
  });

  after(() => {
    server.close();
  });

  it("lists entries and extracts individual files via range requests", async () => {
    const remoteZip = new RemoteZip(url);
    const names = (await remoteZip.list()).map((entry) => entry.name);
    assert.deepEqual(names, ["agency.txt", "stops.txt", "routes.txt"]);
    assert.equal((await remoteZip.read("agency.txt")).toString(), files["agency.txt"]);
    assert.equal((await remoteZip.read("routes.txt")).toString(), "r");
    assert.equal(remoteZip.lastModified, "2026-12-14T17:31:42.000Z");
    assert.ok(ranges.length > 0);
  });
});
