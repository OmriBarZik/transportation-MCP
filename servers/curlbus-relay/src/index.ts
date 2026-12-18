import { createLogger } from "@transit/logger";
import { readEnv } from "./env.ts";
import { CurlbusRelay } from "./relay.ts";

/** Entry point. Configuration comes only from environment variables (see src/env.ts). */
function main(): void {
  const env = readEnv();
  const logger = createLogger({
    scope: "curlbus-relay",
    level: env.LOG_LEVEL,
    format: env.LOG_FORMAT,
  });
  const relay = new CurlbusRelay({
    curlbusUrl: env.CURLBUS_URL,
    cacheSeconds: env.RELAY_CACHE_SECONDS,
    upstreamTimeoutMs: env.RELAY_UPSTREAM_TIMEOUT_MS,
    logger: logger.child("relay"),
  });
  const server = Bun.serve({
    hostname: env.RELAY_HOST,
    port: env.RELAY_PORT,
    fetch: async (request) => await relay.handle(request),
  });
  logger.info("listening", { url: server.url.href, upstream: env.CURLBUS_URL });
}

/**
 * `--healthcheck`: probe this server's own /health and exit 0/1. The image is
 * distroless (no shell, curl or wget), so Docker's HEALTHCHECK runs the binary.
 */
async function healthcheck(): Promise<number> {
  const env = readEnv();
  const host = env.RELAY_HOST === "0.0.0.0" ? "127.0.0.1" : env.RELAY_HOST;
  try {
    const response = await fetch(`http://${host}:${env.RELAY_PORT}/health`, {
      signal: AbortSignal.timeout(3000),
    });
    return response.ok ? 0 : 1;
  } catch {
    return 1;
  }
}

if (process.argv.includes("--healthcheck")) {
  process.exit(await healthcheck());
}

try {
  main();
} catch (error) {
  createLogger({ scope: "curlbus-relay" }).error("fatal", { error });
  process.exit(1);
}
