import type { GetStopScheduleProps } from "../src/service.types.ts";
import type { JsonObject } from "../src/service.types.ts";

/** A fake service's answers, and the schedule queries it was asked. */
export type FakeBoardProps = {
  live?: JsonObject;
  schedule?: (args: GetStopScheduleProps) => JsonObject[];
};

export type FakeBoard = { asked: GetStopScheduleProps[] };

export type NextDayCase = { name: string; nextDay: boolean; date: string };

export type TrainProps = { time: string; next_day?: boolean };
