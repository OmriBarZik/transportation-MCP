import { parseArgs } from "node:util";
import { HEALTH_PATH, createInternalGuard, secure } from "@transit/internal";
import { createLogShipper, createLogger } from "@transit/logger";
import { createMetrics, createUpstreamRecorder } from "@transit/metrics";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { readConfig } from "./config.ts";
import { errorMessage } from "./errors.ts";
import {
  ConcurrencyLimit,
  MAX_MCP_BODY_BYTES,
  guardBodySize,
  guardRequest,
  redirectBrowser,
} from "./request-guard.ts";
import { SERVER_NAME, SERVER_VERSION, createServer, createToolCallCounter } from "./server.ts";
import { TransitService } from "./service.ts";
import { ProviderRests, useProviderRests } from "./util/rest.ts";
import { useUpstreamRecorder } from "./util/upstream.ts";
import type {
  HandleMcpRequestProps,
  WarmGtfsProps,
  ScheduleBackupsProps,
  StopOnSignalProps,
  HealthcheckProps,
} from "./index.types.ts";

/** Handle one Streamable HTTP request in stateless mode (fresh server + transport per request). */
async function handleMcpRequest({
  service,
  toolCalls,
  logger,
  request,
}: HandleMcpRequestProps): Promise<Response> {
  const server = createServer({ service, toolCalls });
  // JSON responses (no SSE stream) let each stateless request finish before the transport closes.
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  try {
    await server.connect(transport);
    return await transport.handleRequest(request);
  } catch (error) {
    logger.error("MCP request failed", { error: errorMessage(error) });
    return new Response(null, { status: 500 });
  } finally {
    await transport.close();
    await server.close();
  }
}

/**
 * Warm the GTFS cache in the background so the first tool call is fast, and
 * start indexing the timetable (minutes on the first start; then from disk).
 */
async function warmGtfs({ service, logger }: WarmGtfsProps): Promise<void> {
  try {
    await service.gtfs.ensureLoaded();
  } catch (error) {
    logger.error("initial GTFS load failed", { error: errorMessage(error) });
  }
  try {
    await service.timetable.ensureReady();
  } catch {
    // Not built yet: ensureReady started the build, which logs its own outcome.
  }
}

/** How often the learned platform database is copied (and uploaded, when a bucket is set). */
const BACKUP_INTERVAL_MS = 24 * 3_600_000;

/**
 * Back up the learned platform database once a day: a consistent copy on the
 * data volume, uploaded to the configured bucket. Nothing runs while the
 * server has no platform database.
 */
function scheduleBackups({ service, config, logger }: ScheduleBackupsProps): void {
  const store = service.platforms;
  if (!store) {
    return;
  }
  const backUp = async (): Promise<void> => {
    try {
      const file = await store.backup({ target: config.backupTarget });
      logger.info("platform backup written", {
        file,
        platforms: store.size,
        uploaded: Boolean(config.backupTarget),
      });
    } catch (error) {
      logger.error("platform backup failed", { error: errorMessage(error) });
    }
  };
  setInterval(() => void backUp(), BACKUP_INTERVAL_MS);
}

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

/** Most `/mcp` requests handled at once (see `ConcurrencyLimit`). */
const MAX_CONCURRENT_MCP_REQUESTS = 32;

/**
 * Serve MCP over Streamable HTTP on HOST:PORT. Routing is Bun's own router:
 * `/mcp` (every method the transport handles), `/internal/health`, anything else 404.
 */
function serve(): void {
  const config = readConfig();
  // Writes only to the container's output: the log shipper reports its own trouble here.
  const local = createLogger({
    scope: SERVER_NAME,
    level: config.logLevel,
    format: config.logFormat,
  });
  const logs = createLogShipper({
    service: "mcp-server",
    version: SERVER_VERSION,
    target: config.metricsTarget,
    logger: local.child("logs"),
  });
  logs.start();
  const logger = createLogger({
    scope: SERVER_NAME,
    level: config.logLevel,
    format: config.logFormat,
    shipper: logs,
  });
  const metrics = createMetrics({
    service: "mcp-server",
    version: SERVER_VERSION,
    target: config.metricsTarget,
    logger: logger.child("metrics"),
  });
  // Before the first outside call (the GTFS warm-up below), so every one is counted and rested.
  useUpstreamRecorder(createUpstreamRecorder(metrics));
  useProviderRests(new ProviderRests({ logger: logger.child("rests") }));
  const service = new TransitService({ config, logger });
  void warmGtfs({ service, logger });
  scheduleBackups({ service, config, logger });
  const toolCalls = createToolCallCounter({ metrics, service });
  const guard = createInternalGuard({ metrics, logger: logger.child("internal") });
  metrics.start();
  const limit = new ConcurrencyLimit(MAX_CONCURRENT_MCP_REQUESTS);
  const server = Bun.serve({
    hostname: config.host,
    port: config.port,
    // Backstop for bodies sent without (or with a false) Content-Length.
    maxRequestBodySize: MAX_MCP_BODY_BYTES,
    routes: {
      // Every answer carries HSTS (`secure`).
      [HEALTH_PATH]: secure((request: Request) =>
        guard.blocks(request) ? new Response(null, { status: 404 }) : Response.json({ ok: true }),
      ),
      // Any other internal path: the same 404 as a path that doesn't exist.
      "/internal/*": secure((request: Request) => {
        guard.blocks(request);
        return new Response(null, { status: 404 });
      }),
      "/mcp": secure(async (request: Request) => {
        const refused = guardRequest({ request, allowed: config });
        if (refused) {
          logger.warn("refused MCP request", {
            host: request.headers.get("host"),
            origin: request.headers.get("origin"),
          });
          return refused;
        }
        const redirect = redirectBrowser(request);
        if (redirect) {
          return redirect;
        }
        const tooLarge = guardBodySize(request);
        if (tooLarge) {
          return tooLarge;
        }
        return await limit.run(
          async () => await handleMcpRequest({ service, toolCalls, logger, request }),
        );
      }),
    },
    fetch: secure(() => new Response(null, { status: 404 })),
  });
  stopOnSignal({ server, metrics, logs, logger });
  logger.info("listening", { version: SERVER_VERSION, url: new URL("/mcp", server.url).href });
}

/**
 * `--healthcheck [--url=…] [--timeout-ms=…]`: probe /internal/health and exit 0/1.
 * The image is distroless (no shell, curl or wget), so Docker's HEALTHCHECK
 * runs the binary itself. Both settings are flags, so the probe needs no
 * environment; by default it checks this server's own address.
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

/** This server's own health URL (0.0.0.0 is not connectable, so probe loopback instead). */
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
  createLogger({ scope: SERVER_NAME }).error("fatal", { error });
  process.exit(1);
}
