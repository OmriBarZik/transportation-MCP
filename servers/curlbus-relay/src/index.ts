import { parseArgs } from "node:util";
import { HEALTH_PATH, createInternalGuard } from "@transit/internal";
import { createLogShipper, createLogger } from "@transit/logger";
import { createMetrics, createUpstreamRecorder } from "@transit/metrics";
import { readConfig } from "./config.ts";
import { CurlbusRelay, notFound } from "./relay.ts";
import type { StopOnSignalProps, HealthcheckProps } from "./index.types.ts";

const RELAY_VERSION = "0.1.0";

/**
 * On SIGTERM (`docker stop`, e.g. when a rollout retires this container) or
 * SIGINT: stop accepting connections, let the requests in flight finish, then
 * exit 0. As PID 1 the process would otherwise ignore SIGTERM and be killed
 * mid-request when Docker's stop timeout runs out.
 */
function stopOnSignal({ server, metrics, logs, logger }: StopOnSignalProps): void {
  const stop = async (signal: NodeJS.Signals): Promise<void> => {
    logger.info("stopping", { signal });
    await server.stop();
    // After the last request, so its counts are in the final values sent.
    await metrics.stop();
    // Last, so the lines about stopping are sent too.
    await logs.stop();
    process.exit(0);
  };
  for (const signal of ["SIGTERM", "SIGINT"] as const) {
    process.once(signal, () => void stop(signal));
  }
}

/** Start the relay on RELAY_HOST:RELAY_PORT, routed by Bun's router (see `CurlbusRelay.routes`). */
function serve(): void {
  const config = readConfig();
  // Writes only to the container's output: the log shipper reports its own trouble here.
  const local = createLogger({
    scope: "curlbus-relay",
    level: config.logLevel,
    format: config.logFormat,
  });
  const logs = createLogShipper({
    service: "curlbus-relay",
    version: RELAY_VERSION,
    target: config.metricsTarget,
    logger: local.child("logs"),
  });
  logs.start();
  const logger = createLogger({
    scope: "curlbus-relay",
    level: config.logLevel,
    format: config.logFormat,
    shipper: logs,
  });
  // The relay counts its calls to curlbus and refused internal requests, besides its container's CPU and memory.
  const metrics = createMetrics({
    service: "curlbus-relay",
    version: RELAY_VERSION,
    target: config.metricsTarget,
    logger: logger.child("metrics"),
  });
  const relay = new CurlbusRelay({
    curlbusUrl: config.curlbusUrl,
    cacheSeconds: config.cacheSeconds,
    upstreamTimeoutMs: config.upstreamTimeoutMs,
    guard: createInternalGuard({ metrics, logger: logger.child("internal") }),
    upstream: createUpstreamRecorder(metrics),
    logger: logger.child("relay"),
  });
  metrics.start();
  const server = Bun.serve({
    hostname: config.host,
    port: config.port,
    // GET only: no request needs a body.
    maxRequestBodySize: 1024,
    routes: relay.routes(),
    fetch: notFound,
  });
  stopOnSignal({ server, metrics, logs, logger });
  logger.info("listening", { url: server.url.href, upstream: config.curlbusUrl });
}

/**
 * `--healthcheck [--url=…] [--timeout-ms=…]`: probe /internal/health and exit 0/1.
 * The image is distroless (no shell, curl or wget), so Docker's HEALTHCHECK
 * runs the binary itself. Both settings are flags, so the probe needs no
 * environment; by default it checks this relay's own address.
 */
async function healthcheck(options: HealthcheckProps): Promise<number> {
  const url = options.url ?? defaultHealthUrl();
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(options.timeoutMs) });
    return response.ok ? 0 : 1;
  } catch {
    return 1;
  }
}

/** This relay's own health URL (0.0.0.0 is not connectable, so probe loopback instead). */
function defaultHealthUrl(): string {
  const config = readConfig();
  const host = config.host === "0.0.0.0" ? "127.0.0.1" : config.host;
  return `http://${host}:${config.port}${HEALTH_PATH}`;
}

const { values: flags } = parseArgs({
  options: {
    healthcheck: { type: "boolean", default: false },
    url: { type: "string" },
    "timeout-ms": { type: "string", default: "3000" },
  },
});

if (flags.healthcheck) {
  process.exit(await healthcheck({ url: flags.url, timeoutMs: Number(flags["timeout-ms"]) }));
}

try {
  serve();
} catch (error) {
  createLogger({ scope: "curlbus-relay" }).error("fatal", { error });
  process.exit(1);
}
