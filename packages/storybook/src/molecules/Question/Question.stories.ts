import Question from "@transit/brand/molecules/Question.astro";
import Box from "../../drawing/Box.astro";
import { looks, place, tryIt } from "../../drawing/drawing.ts";
import type { AstroMeta } from "../../drawing/drawing.types.ts";

export default { title: "Molecules/Question", component: Question } satisfies AstroMeta;

/** Pick a kind of transport, and type any question. While a box is empty, the example shows. */
export const TryIt = tryIt({
  blank: "Question",
  args: { mode: "bus", number: "5", question: "", answer: "" },
  argTypes: {
    mode: {
      name: "mode",
      control: "inline-radio",
      options: ["bus", "rail", "light_rail", "share_taxi"],
    },
  },
  data: ({ args: { mode, number, question, answer }, words }) => ({
    $: { class: `question ${mode}` },
    stub: { number },
    question: question || words.question,
    answer: answer || words.answer,
  }),
});

/** A list of them: a thin line under each. */
export const List = looks(({ words: { question, answer } }) =>
  place({
    component: Box,
    content: [
      { mode: "bus", number: 5 },
      { mode: "rail", number: 759 },
      { mode: "light_rail", number: 1 },
    ].map((line) => place({ component: Question, props: { ...line, question, answer } })),
  }),
);
