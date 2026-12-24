import type { CreateInternalGuardProps, InternalGuard } from "./guard.types.ts";

/** Where every route that only the server itself, Docker and other containers use lives. */
export const INTERNAL_PREFIX = "/internal";

/** The health check every server answers, for Docker and the deploy scripts. */
export const HEALTH_PATH = `${INTERNAL_PREFIX}/health`;

/**
 * Headers Cloudflare's edge sets on every request it passes on, through the
 * tunnel too. A visitor can't remove them (Cloudflare overwrites or appends
 * them), and nothing inside the server sends them, so any one of them means
 * the request came from the internet. A caller inside who adds one only gets
 * itself refused.
 */
const CLOUDFLARE_HEADERS = ["cf-ray", "cf-connecting-ip", "cdn-loop", "cf-visitor", "cf-ipcountry"];

const DEFAULT_LOGS_PER_MINUTE = 20;
const MINUTE_MS = 60_000;
/** Longest path written to the log. */
const MAX_PATH = 200;

/** True when the request passed through Cloudflare (see `CLOUDFLARE_HEADERS`). */
export function cameThroughCloudflare(request: Request): boolean {
  return CLOUDFLARE_HEADERS.some((name) => request.headers.has(name));
}

/**
 * The guard in front of every `/internal/*` route: such a route is for the
 * server's own health checks and the containers next to it, never for the
 * internet. A request that came through Cloudflare is refused with a 404 (so
 * nothing tells a scanner the path exists), counted in `internal.blocked`
 * (`internal_blocked_total{reason}` in Grafana) and logged as a warning with
 * its path and Cloudflare's ray id, nothing else about who sent it.
 */
export function createInternalGuard(options: CreateInternalGuardProps): InternalGuard {
  const { metrics, logger, logsPerMinute = DEFAULT_LOGS_PER_MINUTE, now = Date.now } = options;
  const blocked = metrics.counter({
    name: "internal.blocked",
    description: "Requests for an internal path that came from the internet, refused with a 404",
    series: [{ reason: "from-internet" }],
  });
  let windowStart = 0;
  let windowLogs = 0;
  let unlogged = 0;
  return {
    blocks(request: Request): boolean {
      if (!cameThroughCloudflare(request)) {
        return false;
      }
      blocked.add({ reason: "from-internet" });
      const time = now();
      if (time - windowStart >= MINUTE_MS) {
        if (unlogged > 0) {
          logger.warn("more internal paths asked for from the internet", { count: unlogged });
        }
        windowStart = time;
        windowLogs = 0;
        unlogged = 0;
      }
      if (windowLogs < logsPerMinute) {
        windowLogs++;
        logger.warn("blocked an internal path asked for from the internet", {
          path: new URL(request.url).pathname.slice(0, MAX_PATH),
          ray: request.headers.get("cf-ray")?.slice(0, 40) ?? "",
        });
      } else {
        unlogged++;
      }
      return true;
    },
  };
}
