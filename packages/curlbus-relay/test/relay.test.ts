import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, before, describe, it } from "node:test";
import { CurlbusRelay } from "../src/relay.ts";
import type { Server } from "node:http";

/** Port of a listening server (throws if it is not listening on TCP). */
function listeningPort(server: Server): number {
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("server is not listening on a TCP port");
  }
  return address.port;
}

/** Start an HTTP server on a random port and return its base URL. */
async function listen(server: Server): Promise<string> {
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  return `http://127.0.0.1:${listeningPort(server)}`;
}

describe("CurlbusRelay", () => {
  const upstreamCalls: string[] = [];
  const upstream = createServer((request, response) => {
    upstreamCalls.push(request.url ?? "");
    if (request.url === "/1") {
      response.writeHead(400).end(JSON.stringify({ errors: ["Invalid stop code 1"] }));
      return;
    }
    response.writeHead(200).end(JSON.stringify({ visits: { "21472": [] } }));
  });
  let relayServer: Server;
  let relayUrl: string;

  before(async () => {
    const upstreamUrl = await listen(upstream);
    const relay = new CurlbusRelay({
      curlbusUrl: upstreamUrl,
      cacheSeconds: 60,
      upstreamTimeoutMs: 5000,
    });
    relayServer = createServer((request, response) => {
      void relay.handle(request, response);
    });
    relayUrl = await listen(relayServer);
  });

  after(() => {
    relayServer.close();
    upstream.close();
  });

  it("forwards curlbus JSON and caches it per stop", async () => {
    const first = await fetch(`${relayUrl}/stops/21472`);
    const second = await fetch(`${relayUrl}/stops/21472`);
    assert.equal(first.status, 200);
    assert.deepEqual(await first.json(), { visits: { "21472": [] } });
    assert.equal(second.status, 200);
    await second.text();
    assert.deepEqual(upstreamCalls, ["/21472"]);
  });

  it("forwards upstream error status and body", async () => {
    const response = await fetch(`${relayUrl}/stops/1`);
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { errors: ["Invalid stop code 1"] });
  });

  it("rejects anything that is not GET /stops/<digits>", async () => {
    const badPath = await fetch(`${relayUrl}/stops/abc`);
    assert.equal(badPath.status, 404);
    await badPath.text();
    const traversal = await fetch(`${relayUrl}/stops/..%2F..%2Fetc`);
    assert.equal(traversal.status, 404);
    await traversal.text();
    const post = await fetch(`${relayUrl}/stops/21472`, { method: "POST" });
    assert.equal(post.status, 405);
    await post.text();
    const health = await fetch(`${relayUrl}/health`);
    assert.deepEqual(await health.json(), { ok: true });
  });
});
