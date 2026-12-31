import type { Linter } from "eslint";

/** A `<style>` with something in it. */
const STYLE = /(<style\b[^>]*>)(.*?)<\/style>/gs;

/**
 * The styles of an `.astro` file, each as a stylesheet. All around them is
 * blank, so a problem's line and column are those of the page.
 */
function styleBlocks(text: string): Linter.ProcessorFile[] {
  return [...text.matchAll(STYLE)].map(({ 1: tag = "", 2: styles = "", index }, count) => ({
    text: text.slice(0, index + tag.length).replaceAll(/[^\n]/g, " ") + styles,
    filename: `style-${count}.css`,
  }));
}

/**
 * Lints the `<style>` of an `.astro` file as a stylesheet, beside what another
 * processor takes out of it (the one of `eslint-plugin-astro`: its scripts).
 */
export function withStyles(inner: Linter.Processor): Linter.Processor {
  /** How many blocks the other processor took from each file that is being linted. */
  const others = new Map<string, number>();
  return {
    ...inner,
    preprocess: (text, filename) => {
      const blocks = inner.preprocess?.(text, filename) ?? [text];
      others.set(filename, blocks.length);
      return [...blocks, ...styleBlocks(text)];
    },
    postprocess: (messages, filename) => {
      const count = others.get(filename) ?? 0;
      others.delete(filename);
      const said =
        inner.postprocess?.(messages.slice(0, count), filename) ?? messages.slice(0, count).flat();
      return [...said, ...messages.slice(count).flat()];
    },
  };
}
