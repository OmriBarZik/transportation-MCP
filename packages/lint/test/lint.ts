import { expect } from "bun:test";
import { join } from "node:path";
import type { LintProps } from "./lint.types.ts";

const ROOT = join(import.meta.dir, "..", "..", "..");
/** Code that reads the feed, where both rules hold. */
export const FEED_FILE = "servers/mcp-server/src/sources/example.ts";
/** Other code, where only `no-hidden-capture` does. */
export const OTHER_FILE = "packages/logger/src/example.ts";

/**
 * What our rules say about some code, through the project's own
 * `bunfig.toml`: one line per problem, the rule and the names it gives.
 */
export async function lint({ code, file }: LintProps): Promise<string[]> {
  const run = Bun.spawn(
    [process.execPath, "lint", "--stdin", `--stdin-filename=${file}`, "--format=unix"],
    { cwd: ROOT, stdin: new Blob([code]), stdout: "pipe", stderr: "pipe" },
  );
  const output = await new Response(run.stdout).text();
  // 0 without a problem, 1 with one (of any rule); more means the linter itself failed.
  expect(await run.exited).toBeLessThanOrEqual(1);
  return output
    .split("\n")
    .filter((line) => line.includes("/transit/"))
    .map((line) => {
      const rule = /\/transit\/([\w-]+)\]$/.exec(line)?.[1];
      const names = [...line.matchAll(/`(\w+)`/g)].map(([, name]) => name);
      return `${rule}: ${names.join(", ")}`;
    });
}
