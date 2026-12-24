import type { LogFormat, LogLevel } from "@transit/logger";

/** What the server sends the timetable Worker: one build. */
export type TimetableBuildRequest = {
  url: string;
  cacheDir: string;
  logLevel: LogLevel;
  logFormat: LogFormat;
};

/** What the Worker sends back when the build ends. */
export type TimetableBuildResult = { ok: true } | { ok: false; error: string };
