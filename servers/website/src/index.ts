import { parseArgs } from "node:util";
import { HEALTH_PATH, createInternalGuard } from "@transit/internal";
import { createLogShipper, createLogger } from "@transit/logger";
import { createMetrics } from "@transit/metrics";
import { readConfig } from "./config.ts";
import { INTERACTION_SERIES, Interactions } from "./interactions.ts";
import { SENT_SERIES, SentBytes } from "./sent-bytes.ts";
import { Website } from "./website.ts";
import type { StopOnSignalProps, HealthcheckProps } from "./index.types.ts";

const WEBSITE_VERSION = "0.1.0";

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

/** Start the website on HOST:PORT, routed by Bun's router (see `Website.routes`). */
function serve(): void {
  const config = readConfig();
  // Writes only to the container's output: the log shipper reports its own trouble here.
  const local = createLogger({
    scope: "website",
    level: config.logLevel,
    format: config.logFormat,
  });
  const logs = createLogShipper({
    service: "website",
    version: WEBSITE_VERSION,
    target: config.metricsTarget,
    logger: local.child("logs"),
  });
  logs.start();
  const logger = createLogger({
    scope: "website",
    level: config.logLevel,
    format: config.logFormat,
    shipper: logs,
  });
  const metrics = createMetrics({
    service: "website",
    version: WEBSITE_VERSION,
    target: config.metricsTarget,
    logger: logger.child("metrics"),
  });
  const interactions = new Interactions({
    counter: metrics.counter({
      name: "website.interactions",
      description: "What visitors did on the website, as totals",
      series: INTERACTION_SERIES,
    }),
  });
  const sent = new SentBytes({
    counter: metrics.counter({
      name: "website.sent",
      description: "Bytes of the response bodies the website sent, by kind of file",
      unit: "By",
      series: SENT_SERIES,
    }),
  });
  metrics.start();
  const website = new Website({
    mcpUrl: config.mcpUrl,
    siteUrl: config.siteUrl,
    interactions,
    sent,
    redirect: config.redirect,
    guard: createInternalGuard({ metrics, logger: logger.child("internal") }),
  });
  const server = Bun.serve({
    hostname: config.host,
    port: config.port,
    // No request needs a body: a count is all in its path.
    maxRequestBodySize: 1024,
    routes: website.routes(),
    fetch: website.fallback,
  });
  stopOnSignal({ server, metrics, logs, logger });
  logger.info("listening", {
    url: server.url.href,
    mcpUrl: config.mcpUrl,
    redirectFrom: config.redirect?.fromHosts,
    redirectTo: config.redirect?.to,
  });
}

/**
 * `--healthcheck [--url=…] [--timeout-ms=…]`: probe /internal/health and exit 0/1.
 * The image is distroless (no shell, curl or wget), so Docker's HEALTHCHECK
 * runs the binary itself. Both settings are flags, so the probe needs no
 * environment; by default it checks this website's own address.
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

/** This website's own health URL (0.0.0.0 is not connectable, so probe loopback instead). */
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
  createLogger({ scope: "website" }).error("fatal", { error });
  process.exit(1);
}
