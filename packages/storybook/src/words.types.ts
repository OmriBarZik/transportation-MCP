import type { StoryContext } from "@storybook/web-components-vite";

/** The words a story shows, in one language. */
export type Words = {
  now: string;
  hour: string;
  minutes: string;
  destination: string;
  longDestination: string;
  operator: string;
  aging: string;
  old: string;
  cancelled: string;
  headline: string;
  start: string;
  showAll: string;
  allLines: string;
  text: string;
};

export type WordsOfProps = Pick<StoryContext, "globals">;
