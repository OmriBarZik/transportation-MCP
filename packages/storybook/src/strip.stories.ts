import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { html } from "lit";
import { unsafeHTML } from "lit/directives/unsafe-html.js";
import { stripHtml } from "@transit/brand/strip.ts";
import type { StripArgs } from "./strip.stories.types.ts";

const meta: Meta<StripArgs> = {
  title: "Components/Strip",
  component: "transit-strip",
  argTypes: {
    mode: { control: "inline-radio", options: ["bus", "rail", "light_rail"] },
    planned: { control: "text" },
    live: { control: "text" },
  },
  parameters: {
    // Called by the browser, never by a page that uses the strip.
    controls: { exclude: ["attributeChangedCallback", "connectedCallback", "draw"] },
  },
  args: { mode: "bus", planned: "1 7 12 18 23 29 34 40 45 51 56", live: "1 8 13" },
  render: ({ mode, planned, live }) =>
    html`<transit-strip class=${mode} planned=${planned} live=${live}></transit-strip>`,
};

export default meta;

/** A busy bus line: change the minutes below and see it draw. */
export const Playground: StoryObj<StripArgs> = {};

/** The colour is the mode, the same in light and dark. */
export const EveryMode: StoryObj<StripArgs> = {
  render: ({ planned, live }) =>
    html`<div style="display: grid; gap: 12px">
      ${["bus", "rail", "light_rail"].map(
        (mode) =>
          html`<transit-strip class=${mode} planned=${planned} live=${live}></transit-strip>`,
      )}
    </div>`,
};

/** Only the timetable: no vehicle is seen yet, so there is no hole. */
export const TimetableOnly: StoryObj<StripArgs> = {
  args: { mode: "rail", planned: "18", live: "" },
};

/** The ends of the hour: a vehicle that is here now, and one that comes in 60 minutes. */
export const Edges: StoryObj<StripArgs> = { args: { planned: "0 60", live: "0 60" } };

/** The website's way: the server sends it already drawn, and no script runs. */
export const DrawnByTheServer: StoryObj<StripArgs> = {
  render: ({ mode }) =>
    html`<div class=${mode}>
      ${unsafeHTML(stripHtml({ planned: [2, 17, 32, 47], live: [5, 17] }))}
    </div>`,
};
