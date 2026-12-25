import { inflateRawSync } from "node:zlib";
import { fetchWithTimeout } from "../util/http.ts";
import type {
  RemoteFileInfo,
  ZipEntry,
  FetchRangeProps,
  ReadUInt64Props,
  ParseCentralDirectoryProps,
  StreamProps,
} from "./zip-range.types.ts";

const EOCD_SIGNATURE = 0x06054b50;
const ZIP64_EOCD_LOCATOR_SIGNATURE = 0x07064b50;
const ZIP64_EOCD_SIGNATURE = 0x06064b50;
const CENTRAL_DIRECTORY_SIGNATURE = 0x02014b50;
const LOCAL_HEADER_SIGNATURE = 0x04034b50;
/** Largest possible EOCD record: 22 bytes + a comment of up to 65,535 bytes. */
const MAX_EOCD_LENGTH = 22 + 65_535;
/** ZIP64 EOCD locator (20 bytes) sits right before the EOCD. */
const ZIP64_LOCATOR_LENGTH = 20;
const ZIP64_EOCD_LENGTH = 56;
/**
 * Largest entry inflated in memory (`read`). The small GTFS tables are a few
 * MB; the cap stops a corrupt or hostile archive (a "zip bomb") from inflating
 * into gigabytes. stop_times.txt is streamed (`stream`), never held whole.
 */
const MAX_INFLATED_ENTRY_BYTES = 256 * 1024 * 1024;

/** How reads of the feed are counted: GTFS_URL can point anywhere, so a fixed name. */
const GTFS_RANGE = { service: "mot-gtfs", endpoint: "GET feed zip (range)" };

/**
 * Download bytes `start..endInclusive` of a remote file with an HTTP Range
 * request. If the server ignores Range (HTTP 200) the slice is cut locally.
 */
async function fetchRange({ url, start, endInclusive }: FetchRangeProps): Promise<Buffer> {
  const response = await fetchWithTimeout({
    url,
    headers: { Range: `bytes=${start}-${endInclusive}` },
    timeoutMs: 120_000,
    upstream: GTFS_RANGE,
  });
  if (response.status !== 206 && response.status !== 200) {
    throw new Error(`Range request failed for ${url}: HTTP ${response.status}`);
  }
  const buffer = Buffer.from(await response.arrayBuffer());
  if (response.status === 200) {
    return buffer.subarray(start, endInclusive + 1);
  }
  return buffer;
}

/** HEAD the remote file for its total size and Last-Modified header. */
async function fetchFileInfo(url: string): Promise<RemoteFileInfo> {
  const response = await fetchWithTimeout({
    url,
    method: "HEAD",
    timeoutMs: 30_000,
    upstream: { service: "mot-gtfs", endpoint: "HEAD feed zip" },
  });
  const length = Number(response.headers.get("content-length"));
  if (!response.ok || !Number.isFinite(length) || length <= 0) {
    throw new Error(`Could not determine size of ${url} (HTTP ${response.status})`);
  }
  const lastModified = response.headers.get("last-modified");
  return {
    size: length,
    lastModified: lastModified ? new Date(lastModified).toISOString() : undefined,
  };
}

/** Read a little-endian 64-bit integer as a JS number (safe below 2^53 bytes). */
function readUInt64({ buffer, offset }: ReadUInt64Props): number {
  return Number(buffer.readBigUInt64LE(offset));
}

/**
 * Parse the ZIP central directory into entries. Each record is 46 fixed bytes
 * followed by the file name, an "extra" field and a comment. Sizes and offsets
 * of 0xFFFFFFFF mean "the real 64-bit value is in the ZIP64 extra field"
 * (header id 0x0001), which the MOT archive uses because it is large.
 */
export function parseCentralDirectory({
  directory,
  count,
}: ParseCentralDirectoryProps): ZipEntry[] {
  const entries: ZipEntry[] = [];
  let position = 0;
  for (let index = 0; index < count && position + 46 <= directory.length; index++) {
    if (directory.readUInt32LE(position) !== CENTRAL_DIRECTORY_SIGNATURE) {
      throw new Error("Corrupt ZIP central directory");
    }
    const method = directory.readUInt16LE(position + 10);
    let compressedSize = directory.readUInt32LE(position + 20);
    let uncompressedSize = directory.readUInt32LE(position + 24);
    const nameLength = directory.readUInt16LE(position + 28);
    const extraLength = directory.readUInt16LE(position + 30);
    const commentLength = directory.readUInt16LE(position + 32);
    let localHeaderOffset = directory.readUInt32LE(position + 42);
    const name = directory.subarray(position + 46, position + 46 + nameLength).toString("utf8");

    let extraPosition = position + 46 + nameLength;
    const extraEnd = extraPosition + extraLength;
    while (extraPosition + 4 <= extraEnd) {
      const headerId = directory.readUInt16LE(extraPosition);
      const fieldSize = directory.readUInt16LE(extraPosition + 2);
      if (headerId === 0x0001) {
        let valuePosition = extraPosition + 4;
        if (uncompressedSize === 0xffffffff) {
          uncompressedSize = readUInt64({ buffer: directory, offset: valuePosition });
          valuePosition += 8;
        }
        if (compressedSize === 0xffffffff) {
          compressedSize = readUInt64({ buffer: directory, offset: valuePosition });
          valuePosition += 8;
        }
        if (localHeaderOffset === 0xffffffff) {
          localHeaderOffset = readUInt64({ buffer: directory, offset: valuePosition });
        }
      }
      extraPosition += 4 + fieldSize;
    }
    entries.push({ name, method, compressedSize, uncompressedSize, localHeaderOffset });
    position = extraEnd + commentLength;
  }
  return entries;
}

/**
 * Reads single files out of a ZIP archive that lives on a web server,
 * without downloading the whole archive.
 *
 * Why: the MOT GTFS zip is ~140MB, almost all of it stop_times.txt and
 * shapes.txt. This server only needs agency, routes, stops and translations
 * (a few MB), so fetching just those entries saves ~97% of the download.
 *
 * How: a ZIP file keeps its table of contents (the "central directory") at
 * the END of the file, and every entry's position is listed there. So:
 *   1. HEAD the file to learn its size.
 *   2. Range-request the last ~64KB and scan backwards for the
 *      End Of Central Directory (EOCD) record, which says where the central
 *      directory starts and how big it is (via the ZIP64 records for >4GB
 *      style archives).
 *   3. Range-request the central directory and parse it into entries
 *      (name, compression method, sizes, offset).
 *   4. For each wanted file, Range-request its local header + compressed
 *      bytes and inflate them with zlib.
 * All of it uses plain HTTP Range requests that gtfs.mot.gov.il supports.
 */
export class RemoteZip {
  /** Last-Modified header of the remote archive (feed publication time). */
  lastModified?: string;
  private readonly url: string;
  private entries?: ZipEntry[];
  private size?: number;

  constructor(url: string) {
    this.url = url;
  }

  /** Steps 1–3: locate and parse the central directory (cached after the first call). */
  async list(): Promise<ZipEntry[]> {
    if (this.entries) {
      return this.entries;
    }
    const info = await fetchFileInfo(this.url);
    this.size = info.size;
    this.lastModified = info.lastModified;
    const tailLength = Math.min(
      info.size,
      MAX_EOCD_LENGTH + ZIP64_LOCATOR_LENGTH + ZIP64_EOCD_LENGTH,
    );
    const tail = await fetchRange({
      url: this.url,
      start: info.size - tailLength,
      endInclusive: info.size - 1,
    });
    let eocd = -1;
    for (let position = tail.length - 22; position >= 0; position--) {
      if (tail.readUInt32LE(position) === EOCD_SIGNATURE) {
        eocd = position;
        break;
      }
    }
    if (eocd < 0) {
      throw new Error("ZIP end-of-central-directory not found");
    }
    let count = tail.readUInt16LE(eocd + 10);
    let directorySize = tail.readUInt32LE(eocd + 12);
    let directoryOffset = tail.readUInt32LE(eocd + 16);

    const locator = eocd - ZIP64_LOCATOR_LENGTH;
    if (locator >= 0 && tail.readUInt32LE(locator) === ZIP64_EOCD_LOCATOR_SIGNATURE) {
      const zip64Offset = readUInt64({ buffer: tail, offset: locator + 8 });
      const zip64 = await fetchRange({
        url: this.url,
        start: zip64Offset,
        endInclusive: zip64Offset + ZIP64_EOCD_LENGTH - 1,
      });
      if (zip64.readUInt32LE(0) === ZIP64_EOCD_SIGNATURE) {
        count = readUInt64({ buffer: zip64, offset: 32 });
        directorySize = readUInt64({ buffer: zip64, offset: 40 });
        directoryOffset = readUInt64({ buffer: zip64, offset: 48 });
      }
    }
    const directory = await fetchRange({
      url: this.url,
      start: directoryOffset,
      endInclusive: directoryOffset + directorySize - 1,
    });
    this.entries = parseCentralDirectory({ directory, count });
    return this.entries;
  }

  /**
   * Step 4: download and decompress one entry. The local header is 30 bytes +
   * name + extra, and its extra field can differ in length from the central
   * directory's, so header and data are fetched together with some slack.
   */
  async read(name: string): Promise<Buffer> {
    const entry = await this.entry(name);
    const slack = 30 + 1024;
    const raw = await fetchRange({
      url: this.url,
      start: entry.localHeaderOffset,
      endInclusive:
        Math.min(entry.localHeaderOffset + slack + entry.compressedSize, this.size ?? Infinity) - 1,
    });
    if (raw.readUInt32LE(0) !== LOCAL_HEADER_SIGNATURE) {
      throw new Error(`Corrupt local header for ${name}`);
    }
    const nameLength = raw.readUInt16LE(26);
    const extraLength = raw.readUInt16LE(28);
    const dataStart = 30 + nameLength + extraLength;
    const data = raw.subarray(dataStart, dataStart + entry.compressedSize);
    if (entry.method === 0) {
      return Buffer.from(data);
    }
    if (entry.method === 8) {
      // Throws (ERR_BUFFER_TOO_LARGE) rather than inflate past the cap.
      return inflateRawSync(data, { maxOutputLength: MAX_INFLATED_ENTRY_BYTES });
    }
    throw new Error(`Unsupported ZIP compression method ${entry.method} for ${name}`);
  }

  /** True when the archive has an entry with this name. */
  async has(name: string): Promise<boolean> {
    return (await this.list()).some((candidate) => candidate.name === name);
  }

  /** The central-directory entry of `name`; throws when the archive has none. */
  private async entry(name: string): Promise<ZipEntry> {
    const entries = await this.list();
    const entry = entries.find((candidate) => candidate.name === name);
    if (!entry) {
      throw new Error(`${name} not found in ${this.url}`);
    }
    return entry;
  }

  /**
   * Stream one entry, decompressed, without holding it in memory: for
   * stop_times.txt, which is far larger than the server's RAM once inflated.
   * The local header is read first (its length varies), then the compressed
   * bytes come in one Range request and are inflated as they arrive.
   */
  async stream({
    name,
    timeoutMs = 30 * 60_000,
  }: StreamProps): Promise<ReadableStream<Uint8Array>> {
    const entry = await this.entry(name);
    const header = await fetchRange({
      url: this.url,
      start: entry.localHeaderOffset,
      endInclusive: entry.localHeaderOffset + 29,
    });
    if (header.readUInt32LE(0) !== LOCAL_HEADER_SIGNATURE) {
      throw new Error(`Corrupt local header for ${name}`);
    }
    if (entry.method !== 0 && entry.method !== 8) {
      throw new Error(`Unsupported ZIP compression method ${entry.method} for ${name}`);
    }
    const dataStart =
      entry.localHeaderOffset + 30 + header.readUInt16LE(26) + header.readUInt16LE(28);
    if (entry.compressedSize === 0) {
      return new Blob([]).stream();
    }
    const response = await fetchWithTimeout({
      url: this.url,
      headers: { Range: `bytes=${dataStart}-${dataStart + entry.compressedSize - 1}` },
      timeoutMs,
      upstream: GTFS_RANGE,
    });
    if (response.status !== 206 || !response.body) {
      throw new Error(`Range request failed for ${this.url}: HTTP ${response.status}`);
    }
    return entry.method === 0
      ? response.body
      : response.body.pipeThrough(new DecompressionStream("deflate-raw"));
  }
}
