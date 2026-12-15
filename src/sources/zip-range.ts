/**
 * Minimal ZIP reader that pulls individual entries out of a *remote* ZIP file
 * using HTTP Range requests.
 *
 * The MOT GTFS archive is ~140MB, but most of that is stop_times.txt and
 * shapes.txt. The files this server needs (stops, routes, agency,
 * translations) total only a few MB compressed, so reading just those entries
 * saves ~97% of the download.
 */
import { inflateRawSync } from "node:zlib";
import { fetchWithTimeout } from "../util/http.js";

export interface ZipEntry {
  name: string;
  method: number; // 0 = stored, 8 = deflate
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

const EOCD_SIG = 0x06054b50;
const ZIP64_EOCD_LOCATOR_SIG = 0x07064b50;
const ZIP64_EOCD_SIG = 0x06064b50;
const CDIR_SIG = 0x02014b50;
const LOCAL_SIG = 0x04034b50;

async function fetchRange(url: string, start: number, endInclusive: number): Promise<Buffer> {
  const res = await fetchWithTimeout(url, {
    headers: { Range: `bytes=${start}-${endInclusive}` },
    timeoutMs: 120_000,
  });
  if (res.status !== 206 && res.status !== 200) {
    throw new Error(`Range request failed for ${url}: HTTP ${res.status}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (res.status === 200) {
    // Server ignored the Range header and returned the whole file.
    return buf.subarray(start, endInclusive + 1);
  }
  return buf;
}

async function fetchTotalSize(url: string): Promise<{ size: number; lastModified?: string }> {
  const res = await fetchWithTimeout(url, { method: "HEAD", timeoutMs: 30_000 });
  const len = Number(res.headers.get("content-length"));
  if (!res.ok || !Number.isFinite(len) || len <= 0) {
    throw new Error(`Could not determine size of ${url} (HTTP ${res.status})`);
  }
  const lm = res.headers.get("last-modified");
  return { size: len, lastModified: lm ? new Date(lm).toISOString() : undefined };
}

function readUInt64(buf: Buffer, off: number): number {
  return Number(buf.readBigUInt64LE(off));
}

/** Parse the central directory into entries (handles ZIP64 extra fields). */
export function parseCentralDirectory(cd: Buffer, count: number): ZipEntry[] {
  const entries: ZipEntry[] = [];
  let p = 0;
  for (let i = 0; i < count && p + 46 <= cd.length; i++) {
    if (cd.readUInt32LE(p) !== CDIR_SIG) throw new Error("Corrupt ZIP central directory");
    const method = cd.readUInt16LE(p + 10);
    let compressedSize = cd.readUInt32LE(p + 20);
    let uncompressedSize = cd.readUInt32LE(p + 24);
    const nameLen = cd.readUInt16LE(p + 28);
    const extraLen = cd.readUInt16LE(p + 30);
    const commentLen = cd.readUInt16LE(p + 32);
    let localHeaderOffset = cd.readUInt32LE(p + 42);
    const name = cd.subarray(p + 46, p + 46 + nameLen).toString("utf8");

    // ZIP64 extended information extra field (header id 0x0001).
    let e = p + 46 + nameLen;
    const extraEnd = e + extraLen;
    while (e + 4 <= extraEnd) {
      const id = cd.readUInt16LE(e);
      const size = cd.readUInt16LE(e + 2);
      if (id === 0x0001) {
        let q = e + 4;
        if (uncompressedSize === 0xffffffff) { uncompressedSize = readUInt64(cd, q); q += 8; }
        if (compressedSize === 0xffffffff) { compressedSize = readUInt64(cd, q); q += 8; }
        if (localHeaderOffset === 0xffffffff) { localHeaderOffset = readUInt64(cd, q); q += 8; }
      }
      e += 4 + size;
    }
    entries.push({ name, method, compressedSize, uncompressedSize, localHeaderOffset });
    p = extraEnd + commentLen;
  }
  return entries;
}

export class RemoteZip {
  private entries?: ZipEntry[];
  private size?: number;
  /** Last-Modified header of the remote archive (feed publication time). */
  lastModified?: string;

  constructor(private readonly url: string) {}

  async list(): Promise<ZipEntry[]> {
    if (this.entries) return this.entries;
    const head = await fetchTotalSize(this.url);
    const size = (this.size = head.size);
    this.lastModified = head.lastModified;
    const tailLen = Math.min(size, 65_557 + 20 + 56);
    const tail = await fetchRange(this.url, size - tailLen, size - 1);
    let eocd = -1;
    for (let i = tail.length - 22; i >= 0; i--) {
      if (tail.readUInt32LE(i) === EOCD_SIG) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error("ZIP end-of-central-directory not found");
    let count = tail.readUInt16LE(eocd + 10);
    let cdSize = tail.readUInt32LE(eocd + 12);
    let cdOffset = tail.readUInt32LE(eocd + 16);

    const locator = eocd - 20;
    if (locator >= 0 && tail.readUInt32LE(locator) === ZIP64_EOCD_LOCATOR_SIG) {
      const z64Offset = readUInt64(tail, locator + 8);
      const z64 = await fetchRange(this.url, z64Offset, z64Offset + 56 - 1);
      if (z64.readUInt32LE(0) === ZIP64_EOCD_SIG) {
        count = readUInt64(z64, 32);
        cdSize = readUInt64(z64, 40);
        cdOffset = readUInt64(z64, 48);
      }
    }
    const cd = await fetchRange(this.url, cdOffset, cdOffset + cdSize - 1);
    this.entries = parseCentralDirectory(cd, count);
    return this.entries;
  }

  async read(name: string): Promise<Buffer> {
    const entries = await this.list();
    const entry = entries.find((e) => e.name === name);
    if (!entry) throw new Error(`${name} not found in ${this.url}`);
    // Local header is 30 bytes + name + extra; extra length may differ from
    // the central directory, so fetch header + data with some slack.
    const slack = 30 + 1024;
    const raw = await fetchRange(
      this.url,
      entry.localHeaderOffset,
      Math.min(entry.localHeaderOffset + slack + entry.compressedSize, (this.size ?? Infinity)) - 1,
    );
    if (raw.readUInt32LE(0) !== LOCAL_SIG) throw new Error(`Corrupt local header for ${name}`);
    const nameLen = raw.readUInt16LE(26);
    const extraLen = raw.readUInt16LE(28);
    const start = 30 + nameLen + extraLen;
    const data = raw.subarray(start, start + entry.compressedSize);
    if (entry.method === 0) return Buffer.from(data);
    if (entry.method === 8) return inflateRawSync(data);
    throw new Error(`Unsupported ZIP compression method ${entry.method} for ${name}`);
  }
}
