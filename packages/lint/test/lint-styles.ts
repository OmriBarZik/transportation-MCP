import { join } from "node:path";
import { ESLint } from "eslint";
import type { LintStylesProps } from "./lint-styles.types.ts";

const ROOT = join(import.meta.dir, "..", "..", "..");

/** One line per problem that the project's own ESLint config finds: where it is, and what it says. */
async function problems({ code, file, config }: LintStylesProps): Promise<string[]> {
  const eslint = new ESLint({ cwd: ROOT, overrideConfigFile: join(ROOT, config) });
  const results = await eslint.lintText(code, { filePath: join(ROOT, file) });
  return results.flatMap(({ messages }) =>
    messages.map(({ line, column, message }) => {
      const [said = ""] = message.split(" (rule 4");
      return `${line}:${column} ${said}`;
    }),
  );
}

/** What the linter says about a stylesheet of the brand. */
export async function lintCss(code: string): Promise<string[]> {
  return await problems({
    code,
    file: "packages/brand/src/atoms/Example/example.css",
    config: "css.eslint.config.js",
  });
}

/** What the linter says about a component of the brand. */
export async function lintAstro(code: string): Promise<string[]> {
  return await problems({
    code,
    file: "packages/brand/src/atoms/Example/Example.astro",
    config: "astro.eslint.config.js",
  });
}
