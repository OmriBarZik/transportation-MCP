import { Glob } from "bun";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";

/** The module the preview imports: the whole design system as one stylesheet. */
const NAME = "virtual:brand.css";
const PRINT = fileURLToPath(new URL("../scripts/print-brand-css.ts", import.meta.url));
const BRAND = fileURLToPath(new URL("../../brand/src/", import.meta.url));

/** Packages/brand as a stylesheet, in a process of its own, so a change to it shows without a restart. */
export const brandCss: Plugin = {
  name: "brand-css",
  resolveId: (id) => (id === NAME ? `\0${NAME}` : undefined),
  async load(id) {
    if (id !== `\0${NAME}`) {
      return undefined;
    }
    for await (const file of new Glob("**/*.{ts,css}").scan({ cwd: BRAND, absolute: true })) {
      this.addWatchFile(file);
    }
    return await Bun.$`${process.execPath} ${PRINT}`.text();
  },
};
