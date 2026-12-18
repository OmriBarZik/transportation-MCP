import { dirname, resolve } from "node:path";

/** True when running as a `bun build --compile` binary, whose modules live in Bun's virtual `/$bunfs`. */
function isCompiledBinary(): boolean {
  return import.meta.dirname.startsWith("/$bunfs") || import.meta.dirname.startsWith("B:\\~BUN");
}

/**
 * Root for runtime data, derived from code location, never from input: the
 * package root (servers/mcp-server) from source, or the binary's directory
 * when compiled.
 */
export const DATA_ROOT = isCompiledBinary()
  ? dirname(process.execPath)
  : resolve(import.meta.dirname, "..");

/**
 * The only directory the MCP server writes to. It is fixed in code (not an env
 * var or a tool argument), and is the only writable mount in the container.
 */
export const GTFS_CACHE_DIR = resolve(DATA_ROOT, ".cache", "gtfs");
