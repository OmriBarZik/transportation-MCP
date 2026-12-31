import { build } from "astro";
import { fileURLToPath } from "node:url";

const ROOT = new URL("../", import.meta.url);

/**
 * Build step (before `start`, `build`, a11y, the pictures and the tests): Astro
 * draws every page in src/pages as finished HTML, with one stylesheet and one
 * script, in dist/pages for src/built-pages.ts and src/assets.ts to embed. It
 * runs here, never in the server.
 */
await build({
  root: fileURLToPath(ROOT),
  configFile: false,
  logLevel: "warn",
  outDir: fileURLToPath(new URL("dist/pages/", ROOT)),
  // The one stylesheet and the one script are named plainly: the website puts a hash in their addresses when it starts.
  // Its policy allows no inline style and no inline script.
  build: { format: "preserve", inlineStylesheets: "never" },
  vite: {
    // The names of the viewports (`@media (--sm)`) are still a draft of CSS: the build puts the numbers in.
    css: { lightningcss: { drafts: { customMedia: true } } },
    build: {
      assetsInlineLimit: 0,
      cssCodeSplit: false,
      // The first browsers with `light-dark()`: for older ones Vite would rewrite it, and the themes would stop working.
      cssTarget: ["chrome123", "safari17.5", "firefox120"],
      rolldownOptions: { output: { assetFileNames: "assets/site[extname]" } },
    },
    environments: {
      client: { build: { rolldownOptions: { output: { entryFileNames: "assets/site.js" } } } },
    },
  },
});
