import { build } from "astro";
import { fileURLToPath } from "node:url";

const ROOT = new URL("../view/", import.meta.url);

/**
 * Build step (before `start`, `build`, smoke, a11y and the tests): Astro draws
 * the view's one page (view/src/pages/transit-view.astro) into
 * dist/view/transit-view.html, with its styles and its script minified and
 * inside it, for src/ui/view.ts to embed. It runs here, never in the server,
 * so the server neither carries Astro nor starts a process.
 */
await build({
  root: fileURLToPath(ROOT),
  configFile: false,
  logLevel: "warn",
  outDir: fileURLToPath(new URL("../dist/view/", ROOT)),
  // A chat app shows the view from its text alone, so nothing may be in a file beside it.
  build: { format: "file", inlineStylesheets: "always" },
  vite: {
    // The names of the viewports (`@media (--sm)`) are still a draft of CSS: the build puts the numbers in.
    css: { lightningcss: { drafts: { customMedia: true } } },
    build: {
      assetsInlineLimit: Number.MAX_SAFE_INTEGER,
      // The first browsers with `light-dark()`: for older ones Vite would rewrite it, and the themes would stop working.
      cssTarget: ["chrome123", "safari17.5", "firefox120"],
    },
  },
});
