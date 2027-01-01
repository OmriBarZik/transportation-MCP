import { chmod, mkdir, rename } from "node:fs/promises";
import { join } from "node:path";
import type {
  DownloadForProps,
  ExecutableInProps,
  InstallToolProps,
  PinnedTool,
  ToolDownload,
  ToolPlatform,
} from "./pinned-tool.types.ts";

/** Where the tools are kept between runs (.cache/ is not in git). */
const TOOLS_FOLDER = new URL("../../../.cache/tools/", import.meta.url).pathname;

/** The download for this system; fails, naming the system, when the tool has none. */
function downloadFor({ tool, platform }: DownloadForProps): ToolDownload {
  const isListed = (name: string): name is ToolPlatform => Object.hasOwn(tool.downloads, name);
  if (!isListed(platform)) {
    throw new Error(`${tool.name} ${tool.version} has no pinned download for ${platform}`);
  }
  return tool.downloads[platform];
}

/** The executable's own bytes: the download itself, or one file of the archive it is. */
async function executableIn({ tool, bytes }: ExecutableInProps): Promise<Blob> {
  if (tool.pathInArchive === undefined) {
    return new Blob([bytes]);
  }
  const files = await new Bun.Archive(bytes).files();
  const file = files.get(tool.pathInArchive);
  if (file === undefined) {
    throw new Error(`${tool.name} ${tool.version}: no ${tool.pathInArchive} in the download`);
  }
  return file;
}

/**
 * The path of a pinned tool, downloaded the first time. Its download must have the
 * SHA-256 written next to its address, or nothing is kept.
 */
export async function installTool({ tool, folder, platform }: InstallToolProps): Promise<string> {
  const path = join(folder, `${tool.name}-${tool.version}-${platform}`);
  if (await Bun.file(path).exists()) {
    return path;
  }
  const { url, sha256 } = downloadFor({ tool, platform });
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`${tool.name} ${tool.version}: HTTP ${response.status} from ${url}`);
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  const actual = new Bun.CryptoHasher("sha256").update(bytes).digest("hex");
  if (actual !== sha256) {
    throw new Error(`${tool.name} ${tool.version}: ${url} has SHA-256 ${actual}, not ${sha256}`);
  }
  await mkdir(folder, { recursive: true });
  // Renamed into place whole, so a run that is stopped, or one next to it, never leaves half a file.
  const partial = `${path}.${process.pid}`;
  await Bun.write(partial, await executableIn({ tool, bytes }));
  await chmod(partial, 0o755);
  await rename(partial, path);
  return path;
}

/** The path of a pinned tool for this computer. */
export async function toolPath(tool: PinnedTool): Promise<string> {
  const platform = `${process.platform}-${process.arch}`;
  return await installTool({ tool, folder: TOOLS_FOLDER, platform });
}
