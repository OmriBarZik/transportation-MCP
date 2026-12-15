#!/usr/bin/env node
import { createServer as createHttpServer, IncomingMessage, ServerResponse } from "node:http";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { loadConfig } from "./config.js";
import { createServer, SERVER_NAME, SERVER_VERSION } from "./server.js";
import { TransitService } from "./service.js";
import { configureProxyFromEnv } from "./util/proxy.js";

const log = (m: string) => process.stderr.write(`[${SERVER_NAME}] ${m}\n`);

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    process.stdout.write(`${SERVER_NAME} ${SERVER_VERSION}\n\nUsage:\n  israel-transit-mcp            # stdio transport (default)\n  israel-transit-mcp --http     # Streamable HTTP on $PORT (default 3000), path /mcp\n\nSee README.md for environment variables.\n`);
    return;
  }
  await configureProxyFromEnv(log);
  const cfg = loadConfig();
  const svc = new TransitService(cfg, log);

  // Warm the GTFS cache in the background so the first tool call is fast.
  svc.gtfs.ensureLoaded().catch((e) => log(`Initial GTFS load failed: ${e.message}`));

  if (args.includes("--http")) {
    const port = Number(process.env.PORT ?? 3000);
    const host = process.env.HOST ?? "127.0.0.1";
    const http = createHttpServer(async (req: IncomingMessage, res: ServerResponse) => {
      if (req.url === "/health") {
        res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ ok: true }));
        return;
      }
      if (!req.url?.startsWith("/mcp")) {
        res.writeHead(404).end();
        return;
      }
      // Stateless mode: a fresh server+transport per request.
      const server = createServer(svc);
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
      res.on("close", () => {
        transport.close().catch(() => {});
        server.close().catch(() => {});
      });
      try {
        await server.connect(transport);
        await transport.handleRequest(req, res);
      } catch (err) {
        log(`HTTP request failed: ${(err as Error).message}`);
        if (!res.headersSent) res.writeHead(500).end();
      }
    });
    http.listen(port, host, () => log(`Streamable HTTP MCP server on http://${host}:${port}/mcp`));
  } else {
    const server = createServer(svc);
    await server.connect(new StdioServerTransport());
    log(`${SERVER_NAME} ${SERVER_VERSION} running on stdio`);
  }
}

main().catch((err) => {
  log(`Fatal: ${err?.stack ?? err}`);
  process.exit(1);
});
