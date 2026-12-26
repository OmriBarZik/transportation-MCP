import { buildViewPage } from "./build-view.ts";
import type { CompileConfig } from "./build.types.ts";

/**
 * `bun run build`: the MCP server as one executable, built with Bun's JS API
 * from the config below instead of command-line flags. First the minified view
 * page (scripts/build-view.ts), which the executable embeds.
 */

const ROOT = new URL("..", import.meta.url).pathname;

/** The executable: what each option does, and why it is on. */
const COMPILE: CompileConfig = {
  outfile: `${ROOT}dist/mcp-server`,
  // Compile the JavaScript to machine code ahead of time (`bun compile` does this by default).
  aot: true,
  // Leave out the Bun and Node.js APIs the server never calls.
  trim: true,
  // eval() and new Function() throw: no code from strings in production.
  disallowCodeGenerationFromStrings: true,
  // Don't embed function source code; fn.toString() returns [native code].
  functionSource: false,
};

/** The server and the worker that builds the timetable index, bundled into the one executable. */
const ENTRYPOINTS = [`${ROOT}src/index.ts`, `${ROOT}src/sources/timetable-worker.ts`];

await buildViewPage();
const result = await Bun.build({ entrypoints: ENTRYPOINTS, minify: true, compile: COMPILE });
if (!result.success) {
  throw new Error(`build failed: ${result.logs.map((log) => log.message).join("; ")}`);
}
process.stdout.write(`mcp-server: ${COMPILE.outfile}\n`);
