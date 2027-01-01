import type { StorybookConfig } from "@storybook-astro/framework";
import { fileURLToPath } from "node:url";
import remarkGfm from "remark-gfm";

const SCRIPTS = fileURLToPath(new URL("../scripts/", import.meta.url));

/**
 * What a script prints. It runs in a process of its own: the brand's main entry
 * is made for Bun, and Storybook loads this file in its own way.
 */
async function output(script: string): Promise<string> {
  return await Bun.$`${process.execPath} ${SCRIPTS}${script}`.text();
}

const config: StorybookConfig = {
  // Every story is ours, so there is no HTML from outside to clean.
  framework: {
    name: "@storybook-astro/framework",
    options: { sanitization: { enabled: false } },
  },
  stories: ["../src/**/*.mdx", "../src/**/*.stories.ts"],
  addons: [
    {
      name: "@storybook/addon-docs",
      // Tables in the pages.
      options: { mdxPluginOptions: { mdxCompileOptions: { remarkPlugins: [remarkGfm] } } },
    },
  ],
  storySorts: [
    {
      method: "alphabetical",
      order: [
        "Start here",
        "How it works",
        "Tokens",
        "Illustrations",
        "Atoms",
        "Molecules",
        "Organisms",
      ],
    },
  ],
  core: { disableTelemetry: true, disableWhatsNewNotifications: true },
  previewHead: async (head) => `${head}<style>${await output("print-brand-css.ts")}</style>`,
  previewBody: async (body) => `${body}${await output("print-blanks.ts")}`,
  viteFinal: (vite) => ({
    ...vite,
    // The Astro framework asks Vite to prepare `ts-dedent`, which isn't installed and nothing imports: without this, a warning on every start.
    optimizeDeps: {
      ...vite.optimizeDeps,
      include: vite.optimizeDeps?.include?.filter((name) => name !== "ts-dedent"),
    },
    // The first browsers with `light-dark()`: for older ones Vite would rewrite it, and the themes would stop working.
    build: { ...vite.build, cssTarget: ["chrome123", "safari17.5", "firefox120"] },
  }),
};

export default config;
