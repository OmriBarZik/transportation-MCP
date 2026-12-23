export type ZipEntry = {
  name: string;
  /** 0 = stored (no compression), 8 = deflate. */
  method: number;
  compressedSize: number;
  uncompressedSize: number;
  /** Byte offset of the entry's local file header inside the archive. */
  localHeaderOffset: number;
};

export type RemoteFileInfo = { size: number; lastModified?: string };

export type FetchRangeProps = { url: string; start: number; endInclusive: number };

export type ReadUInt64Props = { buffer: Buffer; offset: number };

export type ParseCentralDirectoryProps = { directory: Buffer; count: number };

export type StreamProps = { name: string; timeoutMs?: number };
