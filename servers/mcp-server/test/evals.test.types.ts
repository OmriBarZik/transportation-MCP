import type { EvalCall } from "../scripts/evals/grade.types.ts";
import type { EvalExpect } from "../scripts/evals/cases.types.ts";

/** A made-up run, what its case expects, and the failures the grader should find. */
export type GradeCase = {
  name: string;
  expect: EvalExpect;
  calls: EvalCall[];
  answer: string;
  failures: string[];
};
