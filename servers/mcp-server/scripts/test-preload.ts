import { buildViewPage } from "./build-view.ts";

// `bun test` preload (bunfig.toml): the server embeds the built view page, so build it first.
await buildViewPage();
