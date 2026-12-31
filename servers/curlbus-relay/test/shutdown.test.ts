import { afterAll, expect, test } from "bun:test";
import { join } from "node:path";
import type { Server, Subprocess } from "bun";
import type { WaitForLineProps } from "./shutdown.test.types.ts";

const ENTRY = join(import.meta.dir, "..", "src", "index.ts");

let upstream: Server<undefined> | undefined;
let relay: Subprocess<"ignore", "pipe", "pipe"> | undefined;

afterAll(async () => {
  relay?.kill("SIGKILL");
  await upstream?.stop(true);
});

/**
 * A free port (the relay's config refuses port 0). Below those the system hands out by
 * itself, so no other program is given it before the server listens on it.
 */
function freePort(): number {
  const port = 10_000 + Math.floor(Math.random() * 20_000);
  try {
    void Bun.serve({ hostname: "127.0.0.1", port, fetch: () => new Response() }).stop(true);
    return port;
  } catch {
    // In use: try another.
    return freePort();
  }
}

/** Read the process's stdout until a line contains this text. */
async function waitForLine({ stream, text }: WaitForLineProps): Promise<void> {
  const decoder = new TextDecoder();
  let seen = "";
  for await (const chunk of stream) {
    seen += decoder.decode(chunk);
    if (seen.includes(text)) {
      return;
    }
  }
  throw new Error(`stream ended before "${text}": ${seen}`);
}

test("relay finishes a request in flight on SIGTERM, then exits 0", async () => {
  const { promise: hit, resolve: upstreamHit } = Promise.withResolvers<void>();
  // A slow curlbus: the relay's request is still in flight when SIGTERM arrives.
  upstream = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: async () => {
      upstreamHit();
      await Bun.sleep(500);
      return Response.json({ visits: { "21472": [] } });
    },
  });
  const port = freePort();
  relay = Bun.spawn(["bun", ENTRY], {
    env: {
      ...process.env,
      RELAY_HOST: "127.0.0.1",
      RELAY_PORT: String(port),
      CURLBUS_URL: upstream.url.origin,
      LOG_FORMAT: "json",
    },
    stdout: "pipe",
    stderr: "pipe",
  });
  const stdout = relay.stdout;
  await waitForLine({ stream: stdout, text: "listening" });

  const response = fetch(`http://127.0.0.1:${port}/stops/21472`);
  await hit;
  relay.kill("SIGTERM");

  expect((await response).status).toBe(200);
  expect(await relay.exited).toBe(0);
});
