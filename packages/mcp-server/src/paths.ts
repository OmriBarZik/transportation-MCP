import { resolve } from "node:path";

/** Package root (packages/mcp-server). Derived from this file's location, never from input. */
export const PACKAGE_ROOT = resolve(import.meta.dirname, "..");

/**
 * The only directory the MCP server writes to. It is fixed in code (not an env
 * var or a tool argument) and is the only path granted `--allow-fs-write`.
 */
export const GTFS_CACHE_DIR = resolve(PACKAGE_ROOT, ".cache", "gtfs");
