import type { LiveBoardProps } from "@transit/brand/organisms/LiveBoard/live-board.types.ts";
import type { LiveRowWords } from "@transit/brand/organisms/LiveRow/live-row.types.ts";
import type { Content } from "./content.types.ts";
import type { SampleTimes } from "./sample-board.types.ts";

/** The sample board's clock starts at 17:00. */
const SAMPLE_HOUR = 17;
const SAMPLE_TIMES: readonly SampleTimes[] = [
  { planned: [1, 7, 12, 18, 23, 29, 34, 40, 45, 51, 56], live: [1, 8, 13], age: "live" },
  { planned: [2, 17, 32, 47], live: [5, 17], age: "live" },
  { planned: [12, 27, 47], live: [15], age: "old" },
  { planned: [18], live: [22], age: "aging" },
];
/** When line 404 should have come. Its strip has no holes: a hole is a real vehicle. */
const NEVER_CAME = [2, 12, 22, 32, 42, 52];

/** A minute of the sample hour as a clock time. */
function clock(minute: number): string {
  return `${SAMPLE_HOUR}:${String(minute).padStart(2, "0")}`;
}

/** The words of a board's rows. */
function rowWords(board: Content["board"]): LiveRowWords {
  return { ...board, inMinutes: board.minutesShort };
}

/** The sample board of the home page: what leaves around a station in the next hour. */
export function sampleBoard(content: Content): LiveBoardProps {
  const { board } = content;
  return {
    name: board.title,
    area: board.area,
    scale: { now: board.now, hour: board.hour },
    words: rowWords(board),
    note: board.note,
    rows: board.rows.map(({ line, mode, to, vehicle }, index) => {
      const { planned, live, age } = SAMPLE_TIMES[index] ?? { planned: [], live: [], age: "live" };
      const [next = 0] = live;
      const [first = next] = planned;
      return {
        number: line,
        mode,
        to,
        notes: [{ text: vehicle }, ...(age === "live" ? [] : [{ text: board.dataAge[age], age }])],
        time: {
          minutes: next,
          clock: clock(next),
          age,
          ...(first !== next && { planned: clock(first) }),
        },
        strip: { planned, live },
        ...(age === "live" && { last: board.live }),
      };
    }),
  };
}

/** The board of the stop where the bus never came: every time on it is crossed out. */
export function emptyBoard(content: Content): LiveBoardProps {
  const { board, notFound } = content;
  const { title, to, vehicle, never, note } = notFound.board;
  return {
    name: title,
    words: rowWords(board),
    note,
    rows: [
      {
        number: 404,
        mode: "bus",
        to,
        notes: [{ text: vehicle }],
        time: { missed: NEVER_CAME.slice(0, 2).map(clock) },
        last: never,
        strip: { planned: NEVER_CAME, live: [] },
      },
    ],
  };
}
