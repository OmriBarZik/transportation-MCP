import css from "@eslint/css";
import transit from "@transit/lint";

/**
 * ESLint for stylesheets only (`bun run lint:css`): `bun lint` reads no CSS. Its rules
 * for scripts are in `bunfig.toml`, and those for `.astro` files in `astro.eslint.config.js`.
 */
export default [
  { ignores: ["**/dist/**", "**/.astro/**", "**/storybook-static/**"] },
  // The five steps themselves. ESLint's CSS parser doesn't know a `@custom-media` with a range.
  { ignores: ["packages/brand/src/tokens/viewports.css"] },
  {
    files: ["**/*.css"],
    plugins: { css, transit },
    language: "css/css",
    linterOptions: { reportUnusedDisableDirectives: "error" },
    rules: {
      "transit/icon-sets-itself": "error",
      "transit/use-tokens": "error",
      "transit/say-why": "error",
    },
  },
  {
    // Here the tokens get their values.
    files: ["packages/brand/src/tokens/tokens.css"],
    rules: { "transit/use-tokens": "off" },
  },
  {
    // Here Icon says how large an icon is.
    files: ["packages/brand/src/atoms/Icon/icon.css"],
    rules: { "transit/icon-sets-itself": "off" },
  },
];
