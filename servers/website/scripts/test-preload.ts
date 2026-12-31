import { fileURLToPath } from "node:url";

// `bun test` preload (bunfig.toml): the website embeds the pages Astro builds, so build them first.
// In a process of its own, so that Astro and Vite never load into the tests.
await Bun.$`${process.execPath} ${fileURLToPath(new URL("build-pages.ts", import.meta.url))}`;
