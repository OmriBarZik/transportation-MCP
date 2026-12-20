import { parseArgs } from "node:util";
import { createLogger } from "@transit/logger";
import { readConfig } from "./config.ts";
import { notFound, siteRoutes } from "./site.ts";
import type { Server } from "bun";
import type { Logger } from "@transit/logger";

/**
 * On SIGTERM (`docker stop`, e.g. when a rollout retires this container) or
 * SIGINT: stop accepting connections, let the requests in flight finish, then
 * exit 0. As PID 1 the process would otherwise ignore SIGTERM.
 */
function stopOnSignal(server: Server<undefined>, logger: Logger): void {
  const stop = async (signal: NodeJS.Signals): Promise<void> => {
    logger.info("stopping", { signal });
    await server.stop();
    process.exit(0);
  };
  for (const signal of ["SIGTERM", "SIGINT"] as const) {
    process.once(signal, () => void stop(signal));
  }
}

/** Start the website on SITE_HOST:SITE_PORT. */
function serve(): void {
  const config = readConfig();
  const logger = createLogger({
    scope: "website",
    level: config.logLevel,
    format: config.logFormat,
  });
  const server = Bun.serve({
    hostname: config.host,
    port: config.port,
    // GET and HEAD only: no request needs a body.
    maxRequestBodySize: 1024,
    routes: siteRoutes(config),
    fetch: notFound,
  });
  stopOnSignal(server, logger);
  logger.info("listening", {
    url: server.url.href,
    publicUrl: config.publicUrl ?? null,
    mcpUrl: config.mcpUrl ?? null,
  });
}

/**
 * `--healthcheck [--url=…] [--timeout-ms=…]`: probe /health and exit 0/1. The
 * image is distroless (no shell, curl or wget), so Docker's HEALTHCHECK runs
 * the binary itself.
 */
async function healthcheck(options: { url?: string; timeoutMs: number }): Promise<number> {
  const url = options.url ?? defaultHealthUrl();
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(options.timeoutMs) });
    return response.ok ? 0 : 1;
  } catch {
    return 1;
  }
}

/** This site's own /health URL (0.0.0.0 is not connectable, so probe loopback instead). */
function defaultHealthUrl(): string {
  const config = readConfig();
  const host = config.host === "0.0.0.0" ? "127.0.0.1" : config.host;
  return `http://${host}:${config.port}/health`;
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
