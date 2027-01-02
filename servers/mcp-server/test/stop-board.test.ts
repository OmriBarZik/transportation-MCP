import { afterEach, beforeEach, expect, setSystemTime, test } from "bun:test";
import { stopBoard } from "../src/tools/stop-board.ts";
import type { BoardService } from "../src/tools/stop-board.types.ts";
import type { GetStopScheduleProps, JsonObject, StopSchedule } from "../src/service.types.ts";
import type {
  FakeBoard,
  FakeBoardProps,
  NextDayCase,
  TrainProps,
} from "./stop-board.test.types.ts";

// 17:00 in Israel (UTC+2) on a Sunday.
const NOW = new Date("2026-12-27T15:00:00Z");
const STOP = { stop_code: "17046", name: "השלום" };

beforeEach(() => setSystemTime(NOW));
afterEach(() => setSystemTime());

/** A service that answers schedules with `schedule` and arrivals with `live`, and records what it was asked. */
function fakeBoard({ live, schedule }: FakeBoardProps): BoardService & FakeBoard {
  const asked: GetStopScheduleProps[] = [];
  const getStopSchedule = async (args: GetStopScheduleProps): Promise<StopSchedule> => {
    asked.push(args);
    const departures = schedule?.(args) ?? [];
    return await Promise.resolve({
      stop: STOP,
      date: args.date ?? "2026-12-27",
      from: args.from_time ?? "16:55",
      to: "18:55",
      source: "MOT GTFS planned timetable",
      count: departures.length,
      departures,
    });
  };
  const getStopArrivals = async (): Promise<JsonObject> =>
    await Promise.resolve(live ?? { stop: STOP, window_minutes: 60, lines: [] });
  return { asked, getStopSchedule, getStopArrivals };
}

const train = ({ time, next_day }: TrainProps): JsonObject => ({
  time,
  line_number: "24",
  mode: "rail",
  to: "נהריה",
  to_en: "Nahariya",
  ...(next_day ? { next_day } : {}),
});

test("a planned board counted in trips asks for the next N departures over a day", async () => {
  const service = fakeBoard({
    schedule: () => [train({ time: "17:08" }), train({ time: "17:38" })],
  });
  const data = await stopBoard({
    service,
    args: { stop_code: "17046", line: "24", planned: true, trips: 5 },
  });
  expect(service.asked).toHaveLength(1);
  expect(service.asked[0]).toMatchObject({ line: "24", hours: 24, limit: 5 });
  expect(data).toMatchObject({ trips: 5, count: 2 });
});

test("an empty planned board says when the next departure is, looking from where its hours end", async () => {
  const service = fakeBoard({
    schedule: (args) => (args.limit === 1 ? [train({ time: "05:12" })] : []),
  });
  const data = await stopBoard({
    service,
    args: { stop_code: "17046", line: "24", date: "2026-12-28", from_time: "02:00" },
  });
  expect(service.asked.at(-1)).toMatchObject({
    line: "24",
    date: "2026-12-28",
    from_time: "04:00",
    hours: 24,
    limit: 1,
  });
  expect(data.next_departure).toEqual({
    date: "2026-12-28",
    time: "05:12",
    line_number: "24",
    mode: "rail",
    to: "נהריה",
    to_en: "Nahariya",
  });
});

test.each<NextDayCase>([
  { name: "on the same day", nextDay: false, date: "2026-12-27" },
  { name: "after midnight", nextDay: true, date: "2026-12-28" },
])("the next departure keeps its date when it leaves $name", async ({ nextDay, date }) => {
  const service = fakeBoard({
    schedule: (args) => (args.limit === 1 ? [train({ time: "00:40", next_day: nextDay })] : []),
  });
  const data = await stopBoard({
    service,
    args: { stop_code: "17046", date: "2026-12-27", from_time: "21:00" },
  });
  expect(data.next_departure).toMatchObject({ date, time: "00:40" });
});

test("a live board counted in trips adds the planned trips after its own arrivals", async () => {
  const live = {
    stop: STOP,
    window_minutes: 60,
    lines: [
      {
        line_number: "24",
        arrivals: [{ minutes: 8, eta: "17:09", planned: "17:08", trust: "live" }],
      },
    ],
  };
  const service = fakeBoard({
    live,
    schedule: () => [
      train({ time: "16:56" }),
      train({ time: "17:08" }),
      train({ time: "17:38" }),
      train({ time: "18:08" }),
      train({ time: "18:38" }),
      train({ time: "19:08" }),
      train({ time: "19:38" }),
    ],
  });
  const data = await stopBoard({ service, args: { stop_code: "17046", line: "24", trips: 5 } });
  expect(service.asked).toHaveLength(1);
  expect(service.asked[0]).toMatchObject({
    date: "2026-12-27",
    from_time: "17:00",
    hours: 24,
    limit: 15,
  });
  // 16:56 has left, and 17:08 is the live arrival already on the board.
  expect(data.upcoming).toMatchObject([
    { time: "17:38", date: "2026-12-27" },
    { time: "18:08" },
    { time: "18:38" },
    { time: "19:08" },
  ]);
  expect(data.trips).toBe(5);
  expect(data.next_departure).toBeUndefined();
});

test("a board says so when there is no departure within a day either", async () => {
  const service = fakeBoard({});
  const data = await stopBoard({ service, args: { stop_code: "17046", line: "24" } });
  expect(data.next_departure).toBeNull();
});

test("a live board without trips asks for no planned trips", async () => {
  const live = {
    stop: STOP,
    window_minutes: 60,
    lines: [{ line_number: "24", arrivals: [{ planned: "17:08" }] }],
  };
  const service = fakeBoard({ live });
  const data = await stopBoard({ service, args: { stop_code: "17046", line: "24" } });
  expect(service.asked).toEqual([]);
  expect(data).not.toHaveProperty("upcoming");
});

test("an empty live board says when the next planned departure is, from now", async () => {
  const service = fakeBoard({
    schedule: (args) => (args.limit === 1 ? [train({ time: "18:40" })] : []),
  });
  const data = await stopBoard({
    service,
    args: { stop_code: "3700", to_stop: "17034", language: "en" },
  });
  expect(service.asked).toHaveLength(1);
  expect(service.asked[0]).toMatchObject({
    to_stop: "17034",
    date: "2026-12-27",
    from_time: "17:00",
    limit: 1,
  });
  expect(data).toMatchObject({
    next_departure: { date: "2026-12-27", time: "18:40" },
    view_language: "en",
  });
});

test("a planned board says what time it is, so the view knows which day is today", async () => {
  const service = fakeBoard({ schedule: () => [train({ time: "17:08" })] });
  const data = await stopBoard({ service, args: { stop_code: "17046", planned: true } });
  expect(data.now).toBe("2026-12-27T17:00:00+02:00");
});
