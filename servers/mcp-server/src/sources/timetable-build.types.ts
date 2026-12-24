import type { LogFormat, LogLevel } from "@transit/logger";
import type { TimetableBuildRequest } from "./timetable-worker.types.ts";

/** How the timetable Worker logs: the same as the server. */
export type WorkerBuilderProps = { logLevel: LogLevel; logFormat: LogFormat };

/** A running Worker and the build it is asked to run. */
export type WorkerResultProps = { worker: Worker; request: TimetableBuildRequest };
