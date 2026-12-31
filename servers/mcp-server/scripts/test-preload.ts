import { fileURLToPath } from "node:url";

// `bun test` preload (bunfig.toml): the server embeds the view Astro builds, so build it first.
// In a process of its own, so that Astro and Vite never load into the tests.
await Bun.$`${process.execPath} ${fileURLToPath(new URL("build-view.ts", import.meta.url))}`;
