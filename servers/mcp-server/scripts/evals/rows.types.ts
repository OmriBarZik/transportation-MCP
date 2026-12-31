import type { resultRow, savedAnswer } from "./rows.ts";

/** One line of answers.jsonl: an answer the code checks scored, saved before the judge reads it. */
export type SavedAnswer = typeof savedAnswer.infer;

/** One line of results.jsonl: an attempt scored by the code checks and the judge. */
export type ResultRow = typeof resultRow.infer;

/** The part of an arktype schema that says whether a value fits it. */
export type RowSchema<Row> = { allows: (value: unknown) => value is Row };

export type ReadLinesProps<Row> = { path: URL; schema: RowSchema<Row> };

export type AppendLineProps = { path: URL; row: unknown };

/** What names an attempt: its question and which repeat it is. */
export type Attempt = { prompt_id: string; rep: number };
