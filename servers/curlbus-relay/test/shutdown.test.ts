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

/** A port that was free a moment ago (the relay's config refuses port 0). */
function freePort(): number {
  const probe = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
  const { port } = probe;
  void probe.stop(true);
  return port ?? 0;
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
