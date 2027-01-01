/** A system a pinned tool has a download for, as `${process.platform}-${process.arch}`. */
export type ToolPlatform = "darwin-arm64" | "darwin-x64" | "linux-arm64" | "linux-x64";

/** A file to download, and the SHA-256 it must have. */
export type ToolDownload = { url: string; sha256: string };

/** A command-line tool from outside npm, at one exact version on every system. */
export type PinnedTool = {
  name: string;
  version: string;
  downloads: Record<ToolPlatform, ToolDownload>;
  /** The path of the executable inside the download, when that is a .tar.gz. */
  pathInArchive?: string;
};

export type InstallToolProps = { tool: PinnedTool; folder: string; platform: string };
export type DownloadForProps = { tool: PinnedTool; platform: string };
export type ExecutableInProps = { tool: PinnedTool; bytes: Uint8Array<ArrayBuffer> };
