import type { LogFormat, LogLevel } from "@transit/logger";
import type { UpstreamTally } from "../util/upstream.types.ts";

/** What the server sends the timetable Worker: one build. */
export type TimetableBuildRequest = {
  url: string;
  cacheDir: string;
  logLevel: LogLevel;
  logFormat: LogFormat;
};

/** What the Worker sends back when the build ends, with the feed downloads it made (to be counted). */
export type TimetableBuildResult = ({ ok: true } | { ok: false; error: string }) & {
  upstream?: UpstreamTally;
};
