import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { html } from "lit";
import type { LineNumberArgs } from "./row.stories.types.ts";
import { wordsOf } from "./words.ts";

const meta: Meta<LineNumberArgs> = {
  title: "Components/Row of a board",
  argTypes: { mode: { control: "inline-radio", options: ["bus", "rail", "light_rail"] } },
  args: { mode: "bus", number: "5" },
  parameters: {
    docs: {
      description: {
        component:
          "The pieces of a row, as classes: `stub` (the line's number), `to` (where it goes) and `time` (when it comes). The website lays them out in a grid and the views in a table, so each page sets the sizes and the places.",
      },
    },
  },
};

export default meta;

/** The line's number on its ticket stub. The colour is the mode. */
export const LineNumber: StoryObj<LineNumberArgs> = {
  render: ({ mode, number }) => html`<p class="stub example-stub ${mode}">${number}</p>`,
};

/** Every mode, side by side. */
export const EveryMode: StoryObj<LineNumberArgs> = {
  render: () =>
    html`<div class="beside">
      ${[
        ["bus", "5"],
        ["rail", "186"],
        ["light_rail", "R1"],
      ].map(([mode, number]) => html`<p class="stub example-stub ${mode}">${number}</p>`)}
    </div>`,
};

/** Where it goes, with the operator under it. A long name takes two lines on a phone. */
export const Destination: StoryObj<LineNumberArgs> = {
  render: (_args, context) => {
    const { destination, longDestination, operator, aging } = wordsOf(context);
    return html`<div class="stack">
      <p class="to"><strong>${destination}</strong> <span>${operator}</span></p>
      <p class="to">
        <strong>${longDestination}</strong> <span>${operator}</span>
        <span class="aging">${aging}</span>
      </p>
    </div>`;
  },
};

/**
 * When it comes. The colour is how old the data is, never how late the vehicle
 * is: green now, orange a few minutes old, red too old to rely on, and no
 * colour for the timetable alone.
 */
export const Time: StoryObj<LineNumberArgs> = {
  render: (_args, context) => {
    const { minutes } = wordsOf(context);
    return html`<div class="stack">
      <p class="time live"><b>7</b> ${minutes} <time>17:07</time></p>
      <p class="time aging"><b>12</b> ${minutes} <s>17:09</s> <time>17:12</time></p>
      <p class="time old"><b>25</b> ${minutes} <time>17:25</time></p>
      <p class="time"><b>40</b> ${minutes} <time>17:40</time></p>
    </div>`;
  },
};

/** All three together, as a row of the board. */
export const WholeRow: StoryObj<LineNumberArgs> = {
  render: ({ mode, number }, context) => {
    const { destination, operator, minutes } = wordsOf(context);
    return html`<div class="example-row ${mode}">
      <p class="stub example-stub">${number}</p>
      <p class="to"><strong>${destination}</strong> <span>${operator}</span></p>
      <p class="time live"><b>7</b> ${minutes}</p>
    </div>`;
  },
};
