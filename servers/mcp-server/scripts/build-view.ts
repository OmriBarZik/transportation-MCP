import { mkdir } from "node:fs/promises";
import { COMPONENT_CSS, TOKENS_CSS } from "@transit/brand";
import type { BunMinifyProps } from "./build-view.types.ts";

/**
 * Build step (before `start`, `build`, smoke, a11y and the tests): the view page
 * with its script and styles through Bun's minifier, and the HTML without
 * indentation, written to dist/transit-view.html for src/ui/view.ts to embed.
 * It runs here, never in the server, so the server neither carries the bundler
 * nor starts a process. The source in src/ui/transit-view.html stays readable.
 */

const SOURCE = new URL("../src/ui/transit-view.html", import.meta.url);
const OUTPUT = new URL("../dist/transit-view.html", import.meta.url);
/** Where the source wants the brand's tokens, its shared components' styles and its icons. */
const TOKENS_MARK = "/* @tokens */";
const COMPONENTS_MARK = "/* @components */";
const ICONS_MARK = "<!-- @icons -->";
/** The icons the view draws, from packages/brand/src/icons. */
const ICONS = ["back", "bus", "enlarge", "forward", "shrink", "train"];
/** The script in the source: a module, to import the shared components. Sent bundled, as a plain script. */
const SCRIPT_TAG = '<script type="module">';
/** Names the script as if it stood beside the page, so its imports are found from there. */
const SCRIPT_NAME = new URL("../src/ui/view.js", import.meta.url).pathname;
/** Where view.ts puts the website's fonts: kept, the styles are minified around it. */
const MARKS = /(\/\* @font-face \*\/)/;

/** HTML without its indentation. */
function outdent(text: string): string {
  return text.replace(/\n\s+/g, "\n");
}

/** Every icon once, named, for the script to copy. Inside HTML an `<svg>` needs no namespace. */
async function iconsHtml(): Promise<string> {
  const icons = await Promise.all(
    ICONS.map(async (name) => {
      const svg = await Bun.file(
        new URL(import.meta.resolve(`@transit/brand/icons/${name}.svg`)),
      ).text();
      return svg.replace(
        '<svg xmlns="http://www.w3.org/2000/svg"',
        `<svg data-icon="${name}" aria-hidden="true"`,
      );
    }),
  );
  return icons.join("");
}

/** Bun's own minifier, on text in memory. */
async function bunMinify({ name, text }: BunMinifyProps): Promise<string> {
  const result = await Bun.build({ entrypoints: [name], files: { [name]: text }, minify: true });
  const [output] = result.outputs;
  if (!result.success || !output) {
    throw new Error(
      `could not minify the view's ${name}: ${result.logs.map((log) => log.message).join("; ")}`,
    );
  }
  return (await output.text()).trim();
}

/** The page as sent: its styles (around the marks) and its script minified. */
async function minifyPage(html: string): Promise<string> {
  const styleStart = html.indexOf("<style>") + "<style>".length;
  const styleEnd = html.indexOf("</style>");
  const scriptTag = html.indexOf(SCRIPT_TAG);
  const scriptStart = scriptTag + SCRIPT_TAG.length;
  const scriptEnd = html.indexOf("</script>");
  const style = await Promise.all(
    html
      .slice(styleStart, styleEnd)
      .replace(TOKENS_MARK, TOKENS_CSS)
      .replace(COMPONENTS_MARK, COMPONENT_CSS)
      .split(MARKS)
      .map((piece) =>
        MARKS.test(piece) || !piece.trim()
          ? Promise.resolve(piece.trim())
          : bunMinify({ name: "/view.css", text: piece }),
      ),
  );
  const script = await bunMinify({ name: SCRIPT_NAME, text: html.slice(scriptStart, scriptEnd) });
  return [
    outdent(html.slice(0, styleStart)),
    style.join(""),
    outdent(html.slice(styleEnd, scriptTag)).replace(ICONS_MARK, await iconsHtml()),
    "<script>",
    script,
    outdent(html.slice(scriptEnd)),
  ].join("");
}

/** Write dist/transit-view.html from the readable source, and say how much smaller it is. */
export async function buildViewPage(): Promise<void> {
  const source = await Bun.file(SOURCE).text();
  const page = await minifyPage(source);
  await mkdir(new URL(".", OUTPUT), { recursive: true });
  await Bun.write(OUTPUT, page);
  process.stdout.write(
    `view page: ${source.length} → ${page.length} bytes (dist/transit-view.html)\n`,
  );
}

// Run as its own step (`bun scripts/build-view.ts`) as well as from scripts/build.ts.
if (import.meta.main) {
  await buildViewPage();
}
