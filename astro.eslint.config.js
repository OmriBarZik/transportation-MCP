import * as parser from "@typescript-eslint/parser";
import { configs } from "eslint-plugin-astro";

/**
 * ESLint for `.astro` files only (`bun run lint:astro`): `bun lint` keeps the rules for
 * everything else, and can't run a plugin beside them. Not called `eslint.config.js`,
 * because `bun lint` stops when it finds one.
 */
export default [
  { ignores: ["**/dist/**", "**/.astro/**"] },
  ...configs.recommended,
  {
    files: ["**/*.astro"],
    languageOptions: { parserOptions: { parser } },
    rules: {
      curly: ["error", "all"],
      eqeqeq: "error",
      "id-length": ["error", { min: 2, properties: "never" }],
      "no-console": "error",
      "no-unused-vars": "error",
      "no-var": "error",
      "prefer-const": "error",
      "astro/no-set-html-directive": "error",
    },
  },
];
