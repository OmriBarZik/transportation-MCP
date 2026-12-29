import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { html } from "lit";
import { unsafeHTML } from "lit/directives/unsafe-html.js";
import { scaleHtml } from "@transit/brand/scale.ts";
import { wordsOf } from "./words.ts";

const meta: Meta = {
  title: "Components/Hour scale",
  component: "transit-scale",
  parameters: {
    controls: { exclude: ["attributeChangedCallback", "connectedCallback", "draw"] },
  },
  render: (_args, context) => {
    const { now, hour } = wordsOf(context);
    return html`<transit-scale now=${now} hour=${hour}></transit-scale>`;
  },
};

export default meta;

/** Now, the quarters, and an hour from now, in the reader's language. */
export const AnHour: StoryObj = {};

/** Its minutes stand right above the strip's. */
export const OverAStrip: StoryObj = {
  render: (_args, context) => {
    const { now, hour } = wordsOf(context);
    return html`<transit-scale now=${now} hour=${hour}></transit-scale>
      <transit-strip class="rail" planned="0 15 30 45 60" live="15"></transit-strip>`;
  },
};

/** The website's way: the server sends it already drawn, and no script runs. */
export const DrawnByTheServer: StoryObj = {
  render: (_args, context) => html`${unsafeHTML(scaleHtml(wordsOf(context)))}`,
};
