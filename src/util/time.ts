export const TZ = "Asia/Jerusalem";

const partsFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

function parts(d: Date): Record<string, string> {
  const o: Record<string, string> = {};
  for (const p of partsFmt.formatToParts(d)) o[p.type] = p.value;
  return o;
}

/** Offset of Israel local time from UTC, in minutes, at instant `d`. */
export function israelOffsetMinutes(d: Date): number {
  const p = parts(d);
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return Math.round((asUtc - Math.floor(d.getTime() / 1000) * 1000) / 60000);
}

/** ISO 8601 string in Israel local time with explicit offset, e.g. 2026-12-15T09:38:00+02:00 */
export function toIsraelIso(d: Date): string {
  const p = parts(d);
  const off = israelOffsetMinutes(d);
  const sign = off >= 0 ? "+" : "-";
  const abs = Math.abs(off);
  const oh = String(Math.floor(abs / 60)).padStart(2, "0");
  const om = String(abs % 60).padStart(2, "0");
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}${sign}${oh}:${om}`;
}

/** "HH:MM" in Israel local time. */
export function toIsraelHHMM(d: Date): string {
  const p = parts(d);
  return `${p.hour}:${p.minute}`;
}

/** Service date (YYYY-MM-DD) in Israel for instant `d`. */
export function israelDate(d: Date = new Date()): string {
  const p = parts(d);
  return `${p.year}-${p.month}-${p.day}`;
}

/**
 * Convert an Israel-local wall-clock date/time to a UTC Date.
 * `date` = YYYY-MM-DD, `time` = HH:MM[:SS] (hours may exceed 23, GTFS-style).
 */
export function israelLocalToUtc(date: string, time = "00:00"): Date {
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm, ss = 0] = time.split(":").map(Number);
  const guess = new Date(Date.UTC(y, m - 1, d, hh, mm, ss));
  // Two passes handle DST transitions.
  let off = israelOffsetMinutes(guess);
  let utc = new Date(guess.getTime() - off * 60000);
  off = israelOffsetMinutes(utc);
  utc = new Date(guess.getTime() - off * 60000);
  return utc;
}

/** Parse loosely formatted timestamps such as "2026-12-15 09:38:00+02:00". */
export function parseTimestamp(s: string | null | undefined): Date | undefined {
  if (!s) return undefined;
  const d = new Date(s.includes("T") ? s : s.replace(" ", "T"));
  return Number.isNaN(d.getTime()) ? undefined : d;
}

export function minutesBetween(from: Date, to: Date): number {
  return Math.round((to.getTime() - from.getTime()) / 6000) / 10;
}

export function isValidDate(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(new Date(s + "T00:00:00Z").getTime());
}
