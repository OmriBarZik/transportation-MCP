import { createServer } from "node:http";
import { readEnv } from "./env.ts";
import { CurlbusRelay } from "./relay.ts";

/** Log to stderr with the relay prefix. */
function log(message: string): void {
  process.stderr.write(`[curlbus-relay] ${message}\n`);
}

/** Entry point. Configuration comes only from environment variables (see src/env.ts). */
function main(): void {
  const env = readEnv();
  const relay = new CurlbusRelay({
    curlbusUrl: env.CURLBUS_URL,
    cacheSeconds: env.RELAY_CACHE_SECONDS,
    upstreamTimeoutMs: env.RELAY_UPSTREAM_TIMEOUT_MS,
    log,
  });
  const server = createServer((request, response) => {
    void relay.handle(request, response);
  });
  server.listen(env.RELAY_PORT, env.RELAY_HOST, () => {
    log(`listening on http://${env.RELAY_HOST}:${env.RELAY_PORT} (upstream ${env.CURLBUS_URL})`);
  });
}

try {
  main();
} catch (error) {
  log(`Fatal: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
  process.exit(1);
}
