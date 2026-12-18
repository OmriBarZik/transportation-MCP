import { createServer as createHttpServer } from "node:http";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { loadConfig } from "./config.ts";
import { errorMessage, errorStack } from "./errors.ts";
import { readEnv } from "./env.ts";
import { SERVER_NAME, SERVER_VERSION, createServer } from "./server.ts";
import { TransitService } from "./service.ts";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Env } from "./env.ts";

/** Log to stderr (stdout is the MCP stdio channel). */
function log(message: string): void {
  process.stderr.write(`[${SERVER_NAME}] ${message}\n`);
}

/** Handle one Streamable HTTP request in stateless mode (fresh server + transport per request). */
async function handleHttpRequest(
  service: TransitService,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  if (request.url === "/health") {
    response
      .writeHead(200, { "Content-Type": "application/json" })
      .end(JSON.stringify({ ok: true }));
    return;
  }
  if (!request.url?.startsWith("/mcp")) {
    response.writeHead(404).end();
    return;
  }
  const server = createServer(service);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  response.on("close", () => {
    void transport.close();
    void server.close();
  });
  try {
    await server.connect(transport);
    await transport.handleRequest(request, response);
  } catch (error) {
    log(`HTTP request failed: ${errorMessage(error)}`);
    if (!response.headersSent) {
      response.writeHead(500).end();
    }
  }
}

/** Serve MCP over Streamable HTTP on HOST:PORT, path /mcp. */
function startHttp(env: Env, service: TransitService): void {
  const httpServer = createHttpServer((request, response) => {
    void handleHttpRequest(service, request, response);
  });
  httpServer.listen(env.PORT, env.HOST, () => {
    log(`Streamable HTTP MCP server on http://${env.HOST}:${env.PORT}/mcp`);
  });
}

/** Serve MCP over stdio. */
async function startStdio(service: TransitService): Promise<void> {
  const server = createServer(service);
  await server.connect(new StdioServerTransport());
  log(`${SERVER_NAME} ${SERVER_VERSION} running on stdio`);
}

/** Warm the GTFS cache in the background so the first tool call is fast. */
async function warmGtfs(service: TransitService): Promise<void> {
  try {
    await service.gtfs.ensureLoaded();
  } catch (error) {
    log(`Initial GTFS load failed: ${errorMessage(error)}`);
  }
}

/** Entry point. Configuration comes only from environment variables (see src/env.ts). */
async function main(): Promise<void> {
  const env = readEnv();
  const service = new TransitService(loadConfig(env), log);
  void warmGtfs(service);
  if (env.TRANSIT_TRANSPORT === "http") {
    startHttp(env, service);
    return;
  }
  await startStdio(service);
}

try {
  await main();
} catch (error) {
  log(`Fatal: ${errorStack(error)}`);
  process.exit(1);
}
