import { createLogger } from "@transit/logger";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { loadConfig } from "./config.ts";
import { errorMessage } from "./errors.ts";
import { readEnv } from "./env.ts";
import { SERVER_NAME, SERVER_VERSION, createServer } from "./server.ts";
import { TransitService } from "./service.ts";
import type { Logger } from "@transit/logger";

/** Handle one Streamable HTTP request in stateless mode (fresh server + transport per request). */
async function handleMcpRequest(
  service: TransitService,
  logger: Logger,
  request: Request,
): Promise<Response> {
  const server = createServer(service);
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

/** Route a request: `/health`, `/mcp`, or 404. */
async function route(service: TransitService, logger: Logger, request: Request): Promise<Response> {
  const { pathname } = new URL(request.url);
  if (pathname === "/health") {
    return Response.json({ ok: true });
  }
  if (pathname === "/mcp") {
    return await handleMcpRequest(service, logger, request);
  }
  return new Response(null, { status: 404 });
}

/** Warm the GTFS cache in the background so the first tool call is fast. */
async function warmGtfs(service: TransitService, logger: Logger): Promise<void> {
  try {
    await service.gtfs.ensureLoaded();
  } catch (error) {
    logger.error("initial GTFS load failed", { error: errorMessage(error) });
  }
}

/**
 * Entry point: serve MCP over Streamable HTTP on HOST:PORT at `/mcp`.
 * Configuration comes only from environment variables (see src/env.ts).
 */
function main(): void {
  const env = readEnv();
  const logger = createLogger({ scope: SERVER_NAME, level: env.LOG_LEVEL, format: env.LOG_FORMAT });
  const service = new TransitService(loadConfig(env), { logger });
  void warmGtfs(service, logger);
  const server = Bun.serve({
    hostname: env.HOST,
    port: env.PORT,
    fetch: async (request) => await route(service, logger, request),
  });
  logger.info("listening", { version: SERVER_VERSION, url: new URL("/mcp", server.url).href });
}

/**
 * `--healthcheck`: probe this server's own /health and exit 0/1. The image is
 * distroless (no shell, curl or wget), so Docker's HEALTHCHECK runs the binary.
 */
async function healthcheck(): Promise<number> {
  const env = readEnv();
  const host = env.HOST === "0.0.0.0" ? "127.0.0.1" : env.HOST;
  try {
    const response = await fetch(`http://${host}:${env.PORT}/health`, {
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
  createLogger({ scope: SERVER_NAME }).error("fatal", { error });
  process.exit(1);
}
