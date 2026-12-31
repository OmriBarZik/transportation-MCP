import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { html } from "lit";
import TOKENS from "@transit/brand/tokens/tokens.css?raw";
import { wordsOf } from "./words.ts";

/** The names of the colours, read from the stylesheet itself. */
const COLOURS = [...TOKENS.matchAll(/--([a-z-]+): (?:#|light-dark)/g)].map((match) => match[1]);

const meta: Meta = { title: "Foundations" };

export default meta;

/**
 * Every colour, by the name CSS uses. The stock is a mode's ticket colour, and
 * stays the same in the dark, with black ink on it.
 */
export const Colours: StoryObj = {
  render: () =>
    html`<div class="stack">
      ${COLOURS.map(
        (name) =>
          html`<p class="swatch">
            <i style="background: var(--${name})"></i><bdi>--${name}</bdi>
          </p>`,
      )}
    </div>`,
};

/**
 * Karantina is for headlines only, and never for a number: its 8 and 0 look the
 * same. Miriam Libre is everything else.
 */
export const Type: StoryObj = {
  render: (_args, context) => {
    const { headline, text } = wordsOf(context);
    return html`<div class="stack">
      <p class="display">${headline}</p>
      <p>${text}</p>
      <p><strong>${text}</strong></p>
    </div>`;
  },
};
