import { Glob } from "bun";
import { optimize } from "svgo";

const SOURCE = new URL("../src/", import.meta.url).pathname;

/**
 * An SVG file, as small as it gets while it looks the same. One decimal place is
 * enough on a grid this small. With none, corners and wheels visibly move.
 */
export function shrinkSvg(svg: string): string {
  return optimize(svg, { multipass: true, floatPrecision: 1 }).data;
}

/** Every icon and illustration of the brand. */
export async function svgFiles(): Promise<string[]> {
  const files = await Array.fromAsync(
    new Glob("{icons,illustrations}/*.svg").scan({ cwd: SOURCE, absolute: true }),
  );
  return files.toSorted();
}

/** `bun run svg`: shrink every file in place. A test fails while one could still be smaller. */
async function main(): Promise<void> {
  for (const path of await svgFiles()) {
    const file = Bun.file(path);
    const before = await file.text();
    const after = shrinkSvg(before);
    if (after !== before) {
      await Bun.write(path, after);
      process.stdout.write(
        `${path.slice(SOURCE.length)}: ${before.length} → ${after.length} bytes\n`,
      );
    }
  }
}

if (import.meta.main) {
  await main();
}
