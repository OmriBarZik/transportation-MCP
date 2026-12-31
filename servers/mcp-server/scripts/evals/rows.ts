import { appendFile, readFile } from "node:fs/promises";
import { type } from "arktype";
import type { AppendLineProps, Attempt, ReadLinesProps } from "./rows.types.ts";

const usage = type({
  input_tokens: "number",
  output_tokens: "number",
  cache_read_input_tokens: "number",
  cache_creation_input_tokens: "number",
});

const checkScores = {
  pass: "number",
  checks: "number",
  tools: "number",
  args: "number",
  board: "number",
  language: "number",
  trust: "number",
  grounded: "number",
  refused: "number",
} as const;

const runMeta = {
  run_at: "string",
  turns: "number",
  retries: "number",
  skill: "boolean",
  effort: "string",
} as const;

/** What an answer and its scored row share. */
const attemptFields = {
  prompt_id: "string",
  rep: "number",
  prompt: "string",
  tags: "string[]",
  model: "string",
  usage,
  stop_reason: "string",
  status: "'ok' | 'truncated'",
  latency_s: "number",
  tool_calls: "number",
} as const;

/** The schema of answers.jsonl. */
export const savedAnswer = type({
  ...attemptFields,
  /** The code checks. `pass` is theirs alone here: the judge hasn't read the answer yet. */
  grade: checkScores,
  /** The failed checks, in words. */
  failures: "string[]",
  /** Empty when there is nothing to judge: a refusal, or a run out of turns. */
  answer: "string",
  calls: type({ name: "string", args: "Record<string, unknown>", text: "string" }).array(),
  meta: runMeta,
});

/** The schema of results.jsonl. */
export const resultRow = type({
  ...attemptFields,
  /** `checks` is every code check; `pass` is the code checks and the judge both. */
  grade: {
    ...checkScores,
    judge: "number",
    judge_answers: "number",
    judge_faithful: "number",
    judge_honest: "number",
    judge_case: "number",
  },
  explanation: {
    pass: "string",
    judge: "string",
    judge_answers: "string",
    judge_faithful: "string",
    judge_honest: "string",
    judge_case: "string",
  },
  judge_model: "string",
  judge_usage: usage,
  meta: {
    ...runMeta,
    judge_retries: "number",
    judge_effort: "string",
    /** What the judge's tokens cost: `batch` is half of `standard`. */
    judge_tier: "'batch' | 'standard'",
  },
});

/** An attempt's name in the files, and its id in a batch (letters, digits, - and _ only, 64 at most). */
export function attemptKey(attempt: Attempt): string {
  return `${attempt.prompt_id}_rep${attempt.rep}`;
}

/** The rows of a .jsonl file that fit the schema; none when there is no file yet. */
export async function readLines<Row>({ path, schema }: ReadLinesProps<Row>): Promise<Row[]> {
  if (!(await Bun.file(path).exists())) {
    return [];
  }
  const rows: Row[] = [];
  for (const line of (await readFile(path, "utf8")).split("\n").filter(Boolean)) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      continue;
    }
    if (schema.allows(parsed)) {
      rows.push(parsed);
    }
  }
  return rows;
}

/** Add one row to a .jsonl file. */
export async function appendLine({ path, row }: AppendLineProps): Promise<void> {
  await appendFile(path, `${JSON.stringify(row)}\n`);
}
