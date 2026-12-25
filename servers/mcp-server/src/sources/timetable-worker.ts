import { LOG_FORMATS, LOG_LEVELS, createLogger } from "@transit/logger";
import { errorMessage } from "../errors.ts";
import { TallyRecorder, useUpstreamRecorder } from "../util/upstream.ts";
import { writeTimetableIndex } from "./gtfs-timetable.ts";
import type { TimetableBuildRequest, TimetableBuildResult } from "./timetable-worker.types.ts";

/** True when a message from the server has the shape of a build request. */
function isBuildRequest(value: unknown): value is TimetableBuildRequest {
  return (
    typeof value === "object" &&
    value !== null &&
    "url" in value &&
    "cacheDir" in value &&
    "logLevel" in value &&
    "logFormat" in value &&
    typeof value.url === "string" &&
    typeof value.cacheDir === "string" &&
    LOG_LEVELS.some((level) => level === value.logLevel) &&
    LOG_FORMATS.some((format) => format === value.logFormat)
  );
}

/** Run one build of the timetable index and say how it ended. */
async function build(request: TimetableBuildRequest): Promise<TimetableBuildResult> {
  const logger = createLogger({
    scope: "timetable-build",
    level: request.logLevel,
    format: request.logFormat,
  });
  // The server's metrics aren't in this Worker: count here and send the tally back.
  const tally = new TallyRecorder();
  useUpstreamRecorder(tally);
  try {
    await writeTimetableIndex({ url: request.url, cacheDir: request.cacheDir, logger });
    return { ok: true, upstream: tally.tally() };
  } catch (error) {
    return { ok: false, error: errorMessage(error), upstream: tally.tally() };
  }
}

/** Answer the one message the server sends: the build to run. */
async function onMessage(event: MessageEvent): Promise<void> {
  const result: TimetableBuildResult = isBuildRequest(event.data)
    ? await build(event.data)
    : { ok: false, error: "The timetable Worker got a message it does not understand" };
  postMessage(result);
}

addEventListener("message", (event) => {
  void onMessage(event);
});
