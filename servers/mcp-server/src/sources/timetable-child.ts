import { resolve } from "node:path";
import { LOG_FORMATS, LOG_LEVELS, createLogger } from "@transit/logger";
import { errorMessage } from "../errors.ts";
import { GTFS_CACHE_DIR, isCompiledBinary } from "../paths.ts";
import { writeTimetableIndex } from "./gtfs-timetable.ts";
import type { LogFormat, LogLevel } from "@transit/logger";
import type { BuildIndexProps } from "./gtfs-timetable.types.ts";
import type { ChildProcessBuilderProps, RunTimetableBuildProps } from "./timetable-child.types.ts";

/** The flag that makes the server binary build the timetable index and exit. */
export const BUILD_TIMETABLE_FLAG = "build-timetable";

/**
 * Building the index for the full MoT feed allocates a few hundred MB that is
 * garbage once the index is on disk. Bun frees it, but keeps most of those
 * pages mapped (live data stays ~30 MB, resident memory stays ~70 MB higher),
 * so a server that built in-process stood on a higher plateau after every
 * rebuild. A child process gives all of it back when it exits.
 *
 * Returns the builder GtfsTimetable runs: it starts this same program with
 * `--build-timetable` and waits for it. The child gets no environment (no
 * secrets): only the feed URL and the log settings, as flags. It always
 * writes to the fixed GTFS_CACHE_DIR.
 */
export function childProcessBuilder({
  logLevel,
  logFormat,
}: ChildProcessBuilderProps): (props: BuildIndexProps) => Promise<void> {
  return async ({ url, cacheDir, logger }: BuildIndexProps): Promise<void> => {
    if (cacheDir !== GTFS_CACHE_DIR) {
      throw new Error("The timetable build process writes only to the fixed GTFS cache directory");
    }
    // From source, run the server's own entry file (not Bun.main, which in tests is the test file).
    const program = isCompiledBinary()
      ? [process.execPath]
      : [process.execPath, resolve(import.meta.dirname, "..", "index.ts")];
    logger.info("starting timetable build process");
    const child = Bun.spawn({
      cmd: [
        ...program,
        `--${BUILD_TIMETABLE_FLAG}`,
        `--gtfs-url=${url}`,
        `--log-level=${logLevel}`,
        `--log-format=${logFormat}`,
      ],
      env: {},
      stdin: "ignore",
      stdout: "inherit",
      stderr: "inherit",
    });
    const code = await child.exited;
    if (code !== 0) {
      throw new Error(
        `The timetable build process failed (exit code ${code}${child.signalCode ? `, ${child.signalCode}` : ""})`,
      );
    }
  };
}

/** A log level name, or the default. */
function logLevelOf(value: string | undefined): LogLevel {
  return LOG_LEVELS.find((level) => level === value) ?? "info";
}

/** A log format name, or the default. */
function logFormatOf(value: string | undefined): LogFormat {
  return LOG_FORMATS.find((format) => format === value) ?? "pretty";
}

/** The feed URL flag, when it is an http(s) URL. */
function feedUrlOf(value: string | undefined): string | undefined {
  try {
    const url = new URL(value ?? "");
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The child side, `--build-timetable --gtfs-url=…`: write a new index as .tmp
 * files in GTFS_CACHE_DIR for the server to swap in. Returns the exit code.
 */
export async function runTimetableBuild(flags: RunTimetableBuildProps): Promise<number> {
  const logger = createLogger({
    scope: "timetable-build",
    level: logLevelOf(flags.logLevel),
    format: logFormatOf(flags.logFormat),
  });
  const url = feedUrlOf(flags.gtfsUrl);
  if (!url) {
    logger.error("--gtfs-url must be an http(s) URL");
    return 2;
  }
  try {
    await writeTimetableIndex({ url, cacheDir: GTFS_CACHE_DIR, logger });
    return 0;
  } catch (error) {
    logger.error("timetable build failed", { error: errorMessage(error) });
    return 1;
  }
}
