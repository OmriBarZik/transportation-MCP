import Anthropic from "@anthropic-ai/sdk";
import { type } from "arktype";
import { JudgeError, judgeRequest, readVerdict } from "./judge.ts";
import { isTransient, MAX_RETRIES } from "./retry.ts";
import { appendLine, readLines } from "./rows.ts";
import type {
  BatchEndedProps,
  BatchOutcome,
  JudgeInBatchProps,
  JudgeItem,
  ReadResultProps,
  SendBatchProps,
  SentBatch,
} from "./judge-batch.types.ts";

/** How often a waiting run asks whether its batch has ended. */
const POLL_MS = 60_000;
/** Every how many polls a waiting run says it is still waiting. */
const POLLS_PER_LINE = 10;
/** How many times an answer is sent to the judge: a broken verdict or a server error gets one more. */
const MAX_TRIES = 2;
/** Errors of a request in a batch that the same request can get past. */
const TRANSIENT_ERRORS = new Set([
  "api_error",
  "overloaded_error",
  "rate_limit_error",
  "timeout_error",
]);

/**
 * One line of a batch log. A batch is open from its `sent` line to its `read`
 * line. The log is only ever added to, so stopping a run at any moment can't
 * lose a batch that was written down.
 */
export const batchLine = type({
  "sent?": {
    id: "string",
    keys: "string[]",
    model: "string",
    effort: "'low' | 'medium' | 'high' | 'xhigh' | 'max'",
    tries: "number",
    sent_at: "string",
  },
  "read?": "string",
});

/** The batches that were sent and whose results were not read yet, oldest first. */
export async function openBatches(log: URL): Promise<SentBatch[]> {
  const lines = await readLines({ path: log, schema: batchLine });
  const read = new Set(lines.map((line) => line.read));
  return lines.flatMap(({ sent }) => (sent && !read.has(sent.id) ? [sent] : []));
}

/** Send answers to the judge as one batch and write the batch down. */
async function sendBatch({
  anthropic,
  log,
  items,
  model,
  effort,
  tries,
}: SendBatchProps): Promise<SentBatch> {
  const batch = await anthropic.messages.batches.create(
    {
      requests: items.map(({ key, testCase, calls, answer }) => ({
        custom_id: key,
        params: judgeRequest({ model, effort, testCase, calls, answer }),
      })),
    },
    { maxRetries: MAX_RETRIES },
  );
  const sent = {
    id: batch.id,
    keys: items.map((item) => item.key),
    model,
    effort,
    tries,
    sent_at: batch.created_at,
  };
  await appendLine({ path: log, row: { sent } });
  return sent;
}

/**
 * Wait until a batch has ended. A lost connection (a laptop that slept) or a
 * failing server only means asking again later.
 */
async function batchEnded({
  anthropic,
  batch,
  log,
  print,
  sleep,
}: BatchEndedProps): Promise<Anthropic.Messages.MessageBatch> {
  for (let polls = 0; ; polls++) {
    try {
      const status = await anthropic.messages.batches.retrieve(batch.id);
      if (status.processing_status === "ended") {
        return status;
      }
    } catch (error) {
      if (error instanceof Anthropic.NotFoundError) {
        throw new Error(
          `${batch.id} is not in this API workspace. Sign in to the one that sent it, or delete ${log.pathname} to have its answers judged again`,
          { cause: error },
        );
      }
      if (!isTransient(error) && !(error instanceof Anthropic.APIConnectionError)) {
        throw error;
      }
    }
    if (polls % POLLS_PER_LINE === 0) {
      print(
        `waiting for the judge: ${batch.keys.length} answers in ${batch.id}, sent ${batch.sent_at}`,
      );
    }
    await sleep(POLL_MS);
  }
}

/**
 * What one result comes to: a verdict, one more try, or a failure. The judge's
 * model is checked against the one the batch was sent with, which can be
 * another than this run's.
 */
function readResult({ result, batch, item }: ReadResultProps): BatchOutcome {
  const last = batch.tries >= MAX_TRIES;
  if (result.type === "errored") {
    const { type: errorType, message } = result.error.error;
    return TRANSIENT_ERRORS.has(errorType) && !last
      ? { kind: "again" }
      : { kind: "failure", failureClass: "api_error", message: `judge: ${errorType}: ${message}` };
  }
  if (result.type !== "succeeded") {
    return {
      kind: "failure",
      failureClass: "api_error",
      message: `judge: the batch was ${result.type} before it got to this answer`,
    };
  }
  if (result.message.stop_reason === "schema_enforcement_failed" && !last) {
    return { kind: "again" };
  }
  try {
    const verdict = readVerdict({
      response: result.message,
      model: batch.model,
      hasCaseClaims: (item.testCase.expect.rubric ?? []).length > 0,
    });
    return { kind: "verdict", verdict: { ...verdict, retries: batch.tries - 1 } };
  } catch (error) {
    if (!(error instanceof JudgeError)) {
      throw error;
    }
    return { kind: "failure", failureClass: "judge_error", message: error.message };
  }
}

/**
 * Judge answers through the Message Batches API, at half the price of calling
 * the judge right away. First come the batches an earlier run left open: their
 * answers are not sent again. The rest go out as one new batch. Then it waits,
 * hands every verdict and failure over, and sends what deserves one more try.
 *
 * A batch is written down as read only after all its results were handed over
 * and its second tries were sent, so a run that stops halfway reads it again.
 */
export async function judgeInBatch<Item extends JudgeItem>({
  anthropic,
  log,
  items,
  model,
  effort,
  onVerdict,
  onFailure,
  print,
  sleep,
}: JudgeInBatchProps<Item>): Promise<void> {
  const byKey = new Map(items.map((item) => [item.key, item]));
  const open = await openBatches(log);
  const held = new Set(open.flatMap((batch) => batch.keys));
  const unsent = items.filter((item) => !held.has(item.key));
  if (unsent.length > 0) {
    open.push(await sendBatch({ anthropic, log, items: unsent, model, effort, tries: 1 }));
  }
  for (let batch = open.shift(); batch; batch = open.shift()) {
    const again: Item[] = [];
    const sentLater = new Set(open.flatMap((later) => later.keys));
    const status = await batchEnded({ anthropic, batch, log, print, sleep });
    if (status.archived_at !== null) {
      // The API keeps results for 29 days. After that the answers need a new verdict.
      const lost = batch.keys.flatMap((key) => (sentLater.has(key) ? [] : (byKey.get(key) ?? [])));
      print(`the results of ${batch.id} are no longer kept: judging its answers again`);
      if (lost.length > 0) {
        open.push(await sendBatch({ anthropic, log, items: lost, model, effort, tries: 1 }));
      }
      await appendLine({ path: log, row: { read: batch.id } });
      continue;
    }
    for await (const { custom_id: key, result } of await anthropic.messages.batches.results(
      batch.id,
      undefined,
      { maxRetries: MAX_RETRIES },
    )) {
      const item = byKey.get(key);
      // Scored by a run that stopped before it wrote the batch down as read, or sent again by it.
      if (!item || sentLater.has(key)) {
        continue;
      }
      const outcome = readResult({ result, batch, item });
      if (outcome.kind === "again") {
        again.push(item);
      } else if (outcome.kind === "failure") {
        await onFailure({ item, failureClass: outcome.failureClass, message: outcome.message });
      } else {
        await onVerdict({ item, verdict: outcome.verdict, effort: batch.effort });
      }
    }
    if (again.length > 0) {
      print(`sending ${again.length} answers to the judge once more`);
      const { model: sameModel, effort: sameEffort } = batch;
      open.push(
        await sendBatch({
          anthropic,
          log,
          items: again,
          model: sameModel,
          effort: sameEffort,
          tries: batch.tries + 1,
        }),
      );
    }
    await appendLine({ path: log, row: { read: batch.id } });
  }
}
