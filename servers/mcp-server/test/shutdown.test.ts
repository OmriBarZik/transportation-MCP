import { afterAll, expect, test } from "bun:test";
import { join } from "node:path";
import type { Subprocess } from "bun";
import type { ReadUntilProps } from "./shutdown.test.types.ts";

const ENTRY = join(import.meta.dir, "..", "src", "index.ts");

let server: Subprocess<"ignore", "pipe", "pipe"> | undefined;

afterAll(() => {
  server?.kill("SIGKILL");
});

/**
 * A free port (the config refuses port 0). Below those the system hands out by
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

test("mcp-server sends HSTS, then stops serving and exits 0 on SIGTERM", async () => {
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
  const health = await fetch(`http://127.0.0.1:${port}/internal/health`);
  expect(health.status).toBe(200);
  // Every answer carries HSTS, also a path that doesn't exist.
  expect(health.headers.get("strict-transport-security")).toBe("max-age=31536000");
  const missing = await fetch(`http://127.0.0.1:${port}/missing`);
  expect(missing.status).toBe(404);
  expect(missing.headers.get("strict-transport-security")).toBe("max-age=31536000");

  server.kill("SIGTERM");

  // Without its handler the process would die of the signal (exit code 143).
  expect(await server.exited).toBe(0);
});
