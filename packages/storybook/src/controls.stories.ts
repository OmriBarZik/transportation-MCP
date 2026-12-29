import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { html } from "lit";
import { wordsOf } from "./words.ts";

const meta: Meta = {
  title: "Components/Controls",
  parameters: {
    docs: {
      description: {
        component:
          "Classes for the browser's own `<button>` and `<a>`: `button` with `filled` or `outlined`, `chip`, and `fading` for a row of chips that scrolls. Everything to tap is at least 44 pixels high.",
      },
    },
  },
};

export default meta;

/** `filled` is the one thing to do on a page; `outlined` is everything else. */
export const Buttons: StoryObj = {
  render: (_args, context) => {
    const { start, showAll } = wordsOf(context);
    return html`<div class="beside">
      <a class="button filled" href="#start">${start}</a>
      <button class="button outlined" type="button">${showAll}</button>
    </div>`;
  },
};

/** Links to one of several things: `aria-current` marks the one on the page now. */
export const LinkChips: StoryObj = {
  render: () =>
    html`<div class="beside">
      <a class="chip" href="#claude" aria-current="true">Claude</a>
      <a class="chip" href="#cursor">Cursor</a>
    </div>`,
};

/** Buttons that pick what a board shows: `aria-pressed` marks the one picked. */
export const FilterChips: StoryObj = {
  render: (_args, context) =>
    html`<div class="beside">
      <button class="chip" type="button" aria-pressed="true">${wordsOf(context).allLines}</button>
      <button class="chip" type="button" aria-pressed="false">5</button>
      <button class="chip" type="button" aria-pressed="false">480</button>
    </div>`,
};

/** A row too long for the page scrolls, and fades at the edge where more hides. */
export const FadingRow: StoryObj = {
  render: () =>
    html`<div class="fading more-after" tabindex="0">
      ${Array.from(
        { length: 24 },
        (_empty, index) =>
          html`<button class="chip" type="button" aria-pressed="false">${index * 7 + 5}</button>`,
      )}
    </div>`,
};
