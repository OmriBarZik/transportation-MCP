import css from "@eslint/css";
import transit from "@transit/lint";
import { withStyles } from "@transit/lint/astro";
import * as parser from "@typescript-eslint/parser";
import { configs, processors } from "eslint-plugin-astro";

/**
 * ESLint for `.astro` files only (`bun run lint:astro`): `bun lint` keeps the rules for
 * scripts, and css.eslint.config.js those for stylesheets. Not called `eslint.config.js`,
 * because `bun lint` stops when it finds one.
 */
export default [
  { ignores: ["**/dist/**", "**/.astro/**"] },
  ...configs.recommended,
  {
    files: ["**/*.astro"],
    languageOptions: { parserOptions: { parser } },
    linterOptions: { reportUnusedDisableDirectives: "error" },
    plugins: { transit },
    processor: withStyles(processors["client-side-ts"]),
    rules: {
      curly: ["error", "all"],
      eqeqeq: "error",
      "id-length": ["error", { min: 2, properties: "never" }],
      "no-console": "error",
      "no-unused-vars": "error",
      "no-var": "error",
      "prefer-const": "error",
      "astro/no-set-html-directive": "error",
      "transit/say-why": "error",
      "transit/use-tokens": "error",
    },
  },
  {
    files: ["**/*.astro/*.ts"],
    plugins: { transit },
    linterOptions: { reportUnusedDisableDirectives: "error" },
    rules: { "transit/use-tokens": "error", "transit/say-why": "error" },
  },
  {
    // What is in a page's own `<style>`, under the rules of css.eslint.config.js.
    files: ["**/*.astro/*.css"],
    plugins: { css, transit },
    language: "css/css",
    linterOptions: { reportUnusedDisableDirectives: "error" },
    rules: {
      "transit/icon-sets-itself": "error",
      "transit/use-tokens": "error",
      "transit/say-why": "error",
    },
  },
];
