import type { LogFormat, LogLevel } from "@transit/logger";

/** How the timetable build process logs: the same as the server. */
export type ChildProcessBuilderProps = { logLevel: LogLevel; logFormat: LogFormat };

/** The flags the timetable build process was started with, as parseArgs gives them. */
export type RunTimetableBuildProps = {
  gtfsUrl?: string;
  logLevel?: string;
  logFormat?: string;
};
