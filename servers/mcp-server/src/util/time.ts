import type { IsraelLocalToUtcOptions, MinutesBetweenOptions } from "./time.types.ts";

export const TZ = "Asia/Jerusalem";

const partsFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

/** Israel-local calendar/clock parts of an instant, as zero-padded strings. */
function israelParts(date: Date): Record<string, string> {
  const parts: Record<string, string> = {};
  for (const part of partsFormatter.formatToParts(date)) {
    parts[part.type] = part.value;
  }
  return parts;
}

/** Offset of Israel local time from UTC, in minutes, at instant `date`. */
export function israelOffsetMinutes(date: Date): number {
  const parts = israelParts(date);
  const asUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second),
  );
  return Math.round((asUtc - Math.floor(date.getTime() / 1000) * 1000) / 60_000);
}

/** ISO 8601 string in Israel local time with explicit offset, e.g. 2026-12-15T09:38:00+02:00 */
export function toIsraelIso(date: Date): string {
  const parts = israelParts(date);
  const offset = israelOffsetMinutes(date);
  const sign = offset >= 0 ? "+" : "-";
  const absolute = Math.abs(offset);
  const offsetHours = String(Math.floor(absolute / 60)).padStart(2, "0");
  const offsetMinutes = String(absolute % 60).padStart(2, "0");
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}${sign}${offsetHours}:${offsetMinutes}`;
}

/** "HH:MM" in Israel local time. */
export function toIsraelHHMM(date: Date): string {
  const parts = israelParts(date);
  return `${parts.hour}:${parts.minute}`;
}

/** Service date (YYYY-MM-DD) in Israel for an instant. */
export function israelDate(date: Date = new Date()): string {
  const parts = israelParts(date);
  return `${parts.year}-${parts.month}-${parts.day}`;
}

/**
 * Convert an Israel-local wall-clock date/time to a UTC Date.
 * `date` = YYYY-MM-DD, `time` = HH:MM[:SS] (hours may exceed 23, GTFS-style).
 * Two passes handle DST transitions.
 */
export function israelLocalToUtc({ date, time = "00:00" }: IsraelLocalToUtcOptions): Date {
  const [year, month, day] = date.split("-").map(Number);
  const [hours, minutes, seconds = 0] = time.split(":").map(Number);
  const guess = new Date(Date.UTC(year, month - 1, day, hours, minutes, seconds));
  const firstOffset = israelOffsetMinutes(guess);
  const firstPass = new Date(guess.getTime() - firstOffset * 60_000);
  const secondOffset = israelOffsetMinutes(firstPass);
  return new Date(guess.getTime() - secondOffset * 60_000);
}

/** Parse loosely formatted timestamps such as "2026-12-15 09:38:00+02:00". */
export function parseTimestamp(value: string | null | undefined): Date | undefined {
  if (!value) {
    return undefined;
  }
  const parsed = new Date(value.includes("T") ? value : value.replace(" ", "T"));
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

/** Minutes from `from` to `to`, rounded to one decimal. */
export function minutesBetween({ from, to }: MinutesBetweenOptions): number {
  return Math.round((to.getTime() - from.getTime()) / 6000) / 10;
}
