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

/** A run and the checks that should score 0 on it. */
export type ScoreCase = { name: string; calls: EvalCall[]; answer: string; zero: string[] };

/** An answer and the clock times in it that no tool returned. */
export type InventedCase = { name: string; answer: string; invented: string[] };
