import { afterAll, expect, test } from "bun:test";
import { join } from "node:path";
import type { Subprocess } from "bun";
import type { ReadUntilProps } from "./shutdown.test.types.ts";

const ENTRY = join(import.meta.dir, "..", "src", "index.ts");

let server: Subprocess<"ignore", "pipe", "pipe"> | undefined;

afterAll(() => {
  server?.kill("SIGKILL");
});

/** A port that was free a moment ago (the config refuses port 0). */
function freePort(): number {
  const probe = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
  const { port } = probe;
  void probe.stop(true);
  return port ?? 0;
}

/** Read the stream until it contains this text; returns everything read. */
async function readUntil({ stream, text }: ReadUntilProps): Promise<string> {
  const decoder = new TextDecoder();
  let seen = "";
  for await (const chunk of stream) {
    seen += decoder.decode(chunk);
    if (seen.includes(text)) {
      return seen;
    }
  }
  return seen;
}

test("mcp-server stops serving and exits 0 on SIGTERM", async () => {
  const port = freePort();
  server = Bun.spawn(["bun", ENTRY], {
    env: {
      ...process.env,
      HOST: "127.0.0.1",
      PORT: String(port),
      // No network: the GTFS warm-up fails at once against a closed local port.
      GTFS_URL: "http://127.0.0.1:9/gtfs.zip",
      LOG_FORMAT: "json",
    },
    stdout: "pipe",
    stderr: "pipe",
  });
  const stdout = server.stdout;
  await readUntil({ stream: stdout, text: '"listening"' });
  expect((await fetch(`http://127.0.0.1:${port}/internal/health`)).status).toBe(200);

  server.kill("SIGTERM");

  // Without its handler the process would die of the signal (exit code 143).
  expect(await server.exited).toBe(0);
});
