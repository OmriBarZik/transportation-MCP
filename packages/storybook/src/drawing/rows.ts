import type { LiveRowProps } from "@transit/brand/organisms/LiveRow/live-row.types.ts";
import type { LiveTableRowProps } from "@transit/brand/organisms/LiveTableRow/live-table-row.types.ts";
import type { PlannedRowProps } from "@transit/brand/organisms/PlannedRow/planned-row.types.ts";
import type { Words } from "./words.types.ts";

/** Three lines at one stop: one on time, one late with data a few minutes old, and one from the timetable alone. */
export function exampleRows(words: Words): LiveRowProps[] {
  const { destination, longDestination, operator, aging, board } = words;
  return [
    {
      number: 5,
      mode: "bus",
      to: destination,
      notes: [{ text: operator }],
      time: { minutes: 7, clock: "17:07", age: "live" },
      last: board.live,
      strip: { planned: [7, 22, 37, 52], live: [7, 24] },
    },
    {
      number: 1,
      mode: "light_rail",
      to: longDestination,
      notes: [{ text: operator }, { text: aging, age: "aging" }],
      time: { minutes: 12, planned: "17:09", clock: "17:12", age: "aging" },
      strip: { planned: [9, 29, 49], live: [12] },
    },
    {
      number: 759,
      mode: "rail",
      to: destination,
      notes: [{ text: operator }],
      time: { minutes: 40, clock: "17:40" },
      strip: { planned: [40], live: [] },
    },
  ];
}

/** A line whose bus never came: its times are crossed out, and its strip has no holes. */
export function missedRow(words: Words): LiveRowProps {
  return {
    number: 404,
    mode: "bus",
    to: words.destination,
    notes: [{ text: words.operator }],
    time: { missed: ["17:02", "17:12"] },
    last: words.board.never,
    strip: { planned: [2, 12, 22, 32, 42, 52], live: [] },
  };
}

/** The rows of a live table: one that opens its trip, one that moved, one cancelled, and one from the timetable alone. */
export function arrivals(words: Words): LiveTableRowProps[] {
  const { destination, longDestination, operator, view } = words;
  const notes = [{ text: operator }];
  return [
    {
      number: 5,
      mode: "bus",
      to: destination,
      notes,
      time: { minutes: 7, clock: "17:07", age: "live", sure: view.upToDate },
      after: [{ clock: "17:22" }, { clock: "17:37", cancelled: true }, { clock: "17:52" }],
      strip: { planned: [7, 22, 37, 52], live: [7, 24] },
      opens: true,
    },
    {
      number: 1,
      mode: "light_rail",
      to: longDestination,
      notes,
      time: { minutes: 12, planned: "17:09", clock: "17:12", age: "aging" },
      strip: { planned: [9, 29, 49], live: [12] },
      opens: true,
    },
    {
      number: 1802,
      mode: "bus",
      to: destination,
      notes,
      time: { minutes: "17:20", states: [view.cancelled] },
      strip: { planned: [20, 50], live: [] },
    },
    {
      number: 759,
      mode: "rail",
      to: destination,
      notes,
      time: { minutes: 40, clock: "17:40" },
      strip: { planned: [40], live: [] },
    },
  ];
}

/** The rows of a timetable: a bus that opens its trip, a train with its platform, and one of the next day. */
export function departures(words: Words): PlannedRowProps[] {
  const { destination, longDestination, operator, view } = words;
  return [
    {
      number: 5,
      mode: "bus",
      to: destination,
      notes: [{ text: operator }],
      time: "17:07",
      opens: true,
    },
    { number: 759, mode: "rail", to: longDestination, time: "17:40", states: [view.platform] },
    {
      number: 1802,
      mode: "bus",
      to: destination,
      notes: [{ text: operator }, { text: view.dropOff }],
      time: "00:15",
      states: [view.nextDay],
    },
  ];
}
