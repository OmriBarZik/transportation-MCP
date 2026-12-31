import { build } from "astro";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// Astro draws blanks/src/pages/blanks.astro, and Storybook puts the result in its page (.storybook/main.ts).
const outDir = await mkdtemp(join(tmpdir(), "blanks-"));
await build({
  root: fileURLToPath(new URL("../blanks/", import.meta.url)),
  configFile: false,
  logLevel: "error",
  outDir,
  build: { format: "file" },
});
const page = await Bun.file(join(outDir, "blanks.html")).text();
await rm(outDir, { recursive: true });
process.stdout.write((page.match(/<template id="blank-.*?<\/template>/gs) ?? []).join("\n"));
