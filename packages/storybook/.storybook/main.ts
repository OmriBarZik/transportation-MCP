import type { StorybookConfig } from "@storybook/web-components-vite";
import { brandCss } from "./brand-css.ts";

const config: StorybookConfig = {
  framework: "@storybook/web-components-vite",
  stories: ["../src/**/*.mdx", "../src/**/*.stories.ts"],
  addons: ["@storybook/addon-docs"],
  core: { disableTelemetry: true, disableWhatsNewNotifications: true },
  viteFinal: (vite) => ({
    ...vite,
    // The first browsers with `light-dark()`: for older ones Vite would rewrite it, and the themes would stop working.
    build: { ...vite.build, cssTarget: ["chrome123", "safari17.5", "firefox120"] },
    plugins: [...(vite.plugins ?? []), brandCss],
  }),
};

export default config;
