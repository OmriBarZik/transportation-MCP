import { isUpstreamTally, upstreamRecorder } from "../util/upstream.ts";
import type { BuildIndexProps } from "./gtfs-timetable.types.ts";
import type { WorkerBuilderProps, WorkerResultProps } from "./timetable-build.types.ts";
import type { TimetableBuildResult } from "./timetable-worker.types.ts";

/** True when a message from the Worker has the shape of a build result. */
function isBuildResult(value: unknown): value is TimetableBuildResult {
  return (
    typeof value === "object" &&
    value !== null &&
    "ok" in value &&
    (value.ok === true || ("error" in value && typeof value.error === "string"))
  );
}

/** The result the Worker posts for the build; rejects when the Worker fails or ends without one. */
async function workerResult({ worker, request }: WorkerResultProps): Promise<TimetableBuildResult> {
  return await new Promise((resolve, reject) => {
    worker.addEventListener("message", (event) => {
      if (isBuildResult(event.data)) {
        resolve(event.data);
      } else {
        reject(new Error("The timetable Worker sent something that is not a build result"));
      }
    });
    worker.addEventListener("error", (event) => {
      reject(new Error(`The timetable Worker failed: ${event.message}`));
    });
    worker.addEventListener("close", () => {
      reject(new Error("The timetable Worker ended without a result"));
    });
    // A Worker takes no target origin (that is window.postMessage); the options say so.
    worker.postMessage(request, { transfer: [] });
  });
}

/**
 * Building the index for the full MoT feed allocates a few hundred MB that is
 * garbage once the index is on disk. Bun frees it, but keeps most of those
 * pages (the live heap is back to ~30 MB, resident memory stays ~70 MB
 * higher), so a server that built on its main thread sat on a higher plateau
 * after every rebuild. A Worker has a heap of its own, and it all goes back
 * when the Worker ends. The MCP server never starts another program
 * (.claude/rules/mcp-server.md).
 *
 * Returns the builder GtfsTimetable runs: writeTimetableIndex in a new Worker,
 * ended as soon as it answers.
 */
export function workerBuilder({
  logLevel,
  logFormat,
}: WorkerBuilderProps): (props: BuildIndexProps) => Promise<void> {
  return async ({ url, cacheDir, logger }: BuildIndexProps): Promise<void> => {
    logger.info("starting timetable build worker");
    const workerUrl = new URL("./timetable-worker.ts", import.meta.url);
    const worker = new Worker(workerUrl.href);
    try {
      const result = await workerResult({
        worker,
        request: { url, cacheDir, logLevel, logFormat },
      });
      // The feed downloads the Worker made, counted with the server's own.
      if (isUpstreamTally(result.upstream)) {
        for (const call of result.upstream) {
          upstreamRecorder().record(call);
        }
      }
      if (!result.ok) {
        throw new Error(result.error);
      }
    } finally {
      worker.terminate();
    }
  };
}
