import { fill, say } from "@transit/brand/client/fill.client.js";
import { WORDS } from "./words.js";

const app = document.getElementById("app");
/** Says "loading" to screen readers; outside the board, so a redraw keeps it. */
const status = document.getElementById("status");
const root = document.documentElement;
const pending = new Map();
let nextId = 1;
let lastSize = "";
let lastResult;
let hostTheme;
/** Rows shown before "Show all". */
const ROW_LIMIT = 6;
/** How many trips a board with a picked line shows. */
const LINE_TRIPS = 5;
/** Stops of a line shown before the first fold, when no vehicle says which matter. */
const STOP_LIMIT = 8;
/** How near a tap on the map must be to a vehicle or a stop, in pixels: about a finger. */
const TAP_REACH = 30;
const TILE_URL = "https://tile.openstreetmap.org";
/** How wide and high a map tile is, in pixels at its own zoom. */
const TILE_SIZE = 256;
/** A live board asks for fresh times every 30 s, waits longer after failures, and stops after 15 min. */
const REFRESH_MS = 30_000;
const LIVE_FOR_MS = 15 * 60_000;
/** A full screen is left standing to be read, so it keeps going longer. */
const FULL_LIVE_FOR_MS = 60 * 60_000;
/** Rows a full screen always shows, however short it is; more when they fit. */
const SIGN_LEAST = 3;
const SIGN_MOST = 14;
/** How often the full screen's clock is set. */
const CLOCK_MS = 5000;
const MAX_WAIT_MS = 5 * 60_000;
/** How many days there are to pick from: today and the six after it. */
const DAYS = 7;
/** Set while a page is redrawn because another stop's board did not load. */
let stopFailed = false;
/** Whether the host lets the view call the server's tools (MCP Apps serverTools, or the Apps SDK). */
let canCallTools = false;
/** What the host offers the view (MCP Apps), from its answer to ui/initialize. */
let hostCapabilities = {};
/** How the host shows the view, and the ways it can (MCP Apps display modes, or the Apps SDK's). */
const display = { mode: "inline", modes: [] };
/** When the last tool result came, for a clock that goes on from the server's time. */
let receivedAt = Date.now();
/** The last account of the board given to the model, so the same one is not sent twice. */
let toldModel = "";
const live = {
  tool: "refresh_stop_board",
  args: undefined,
  /** Grows with every page shown, so an answer for a page already left is dropped. */
  turn: 0,
  since: 0,
  failures: 0,
  timer: 0,
  paused: false,
  /** How long it went on before it paused: the screen may have changed since. */
  pausedAfterMs: 0,
  waiting: false,
};
/**
 * The board on screen: the arguments that drew it, every line seen at the stop, a failed change, which of its
 * choices are open ("when", "line" or neither), and the day whose hours show when it isn't the board's own.
 */
const controls = {
  args: undefined,
  allLines: [],
  failed: false,
  busy: false,
  open: undefined,
  day: undefined,
};
/**
 * Pages the reader opened over the model's own result, the last one on top: a trip
 * (`kind: "trip"`), a line on the map (`kind: "line"`), one of the routes (`kind: "route"`, drawn from
 * `lastResult`), or the board of another stop (`kind: "board"`, drawn from `lastResult` too, which keeps
 * what was under it to go back to).
 */
const pages = [];
/** What the reader picked and unfolded on the line map that is the model's own result. */
let lineState = { picked: undefined, open: new Set() };
/** Which departure the reader has open when the model's own result is one way to get somewhere. */
let routeState = { taken: undefined };
/** The tables the reader opened with "Show all", kept open when the board updates. */
const openTables = new Set();

let lang = "he";
let words = WORDS.he;

/** Send a JSON-RPC message to the host. */
function post(message) {
  window.parent.postMessage({ jsonrpc: "2.0", ...message }, "*");
}

/** Send a request to the host and wait for its result. */
function request({ method, params }) {
  const id = nextId++;
  post({ id, method, params });
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
}

/**
 * A template of the view's (src/templates), with the reader's words in it and
 * this data in its parts: Astro drew it blank, once, into `<template id>`.
 */
function draw({ id, data }) {
  const blank = document.importNode(document.getElementById(id).content, true);
  return fill({ node: say({ node: blank, words }), data });
}

/** One line in place of a screen. */
function showMessage(text) {
  app.replaceChildren(draw({ id: "message", data: { text } }));
}

/** Hebrew (and right to left) for a Hebrew locale, English otherwise. */
function setLanguage(locale) {
  lang = String(locale || "")
    .toLowerCase()
    .startsWith("he")
    ? "he"
    : "en";
  words = WORDS[lang];
  root.lang = lang;
  root.dir = lang === "he" ? "rtl" : "ltr";
}

/** The host's theme, else the system's. */
function setTheme() {
  const dark = hostTheme
    ? hostTheme === "dark"
    : matchMedia("(prefers-color-scheme: dark)").matches;
  root.dataset.theme = dark ? "dark" : "light";
}

/** The text in the view's language: English when there is one and the view is in English. */
function local({ hebrew, english }) {
  return lang === "en" && english ? english : (hebrew ?? "");
}

/** "דן (Dan)" → "דן" in Hebrew, "Dan" in English. */
function operatorName(operator) {
  const match = /^(.*?)\s*\((.+)\)$/.exec(operator ?? "");
  if (match) {
    return local({ hebrew: match[1], english: match[2] });
  }
  // With no English name it stays Hebrew, kept apart so it doesn't reorder the English words after it.
  return operator && lang === "en" ? `\u2068${operator}\u2069` : (operator ?? "");
}

/** The ticket stock of a mode. */
function stock(mode) {
  if (mode === "rail" || mode === "share_taxi") {
    return mode;
  }
  return mode === "light_rail" || mode === "subway" ? "light_rail" : "bus";
}

/** Text kept left to right inside a right-to-left line (times, ranges, English names). */
function ltr(text) {
  return text ? `\u2066${text}\u2069` : "";
}

/** A stop's display name in the view's language. */
function stopName(stop) {
  return stop ? local({ hebrew: stop.name, english: stop.name_en }) : "";
}

/** Minutes since midnight of "HH:MM". */
function minutesOf(clock) {
  const match = /^(\d{1,2}):(\d{2})/.exec(clock ?? "");
  return match ? Number(match[1]) * 60 + Number(match[2]) : undefined;
}

/** Minutes from `from` to `to` ("HH:MM"), across midnight. */
function minutesBetween({ from, to }) {
  const start = minutesOf(from);
  const end = minutesOf(to);
  return start === undefined || end === undefined ? undefined : (end - start + 1440) % 1440;
}

/** The local clock time of an ISO time with an offset (the server sends Israel time). */
function clockOf(iso) {
  return /T(\d{2}:\d{2})/.exec(iso ?? "")?.[1];
}

/** A date (YYYY-MM-DD) as the view's language writes it. */
function dateText(date) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date ?? "");
  if (!match) {
    return "";
  }
  const day = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12));
  return new Intl.DateTimeFormat(lang, {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(day);
}

/** A day as a rider calls it: today, tomorrow, or its weekday and date ("Tue, Dec 29", "יום ג׳, 29.12"). */
function dayLabel({ date, today }) {
  if (date === today) {
    return words.today;
  }
  if (date === dayAfter({ date: today, days: 1 })) {
    return words.tomorrow;
  }
  return new Intl.DateTimeFormat(lang, {
    weekday: "short",
    day: "numeric",
    month: lang === "he" ? "numeric" : "short",
    timeZone: "UTC",
  }).format(new Date(`${date}T12:00:00Z`));
}

/** What a line's stub says. */
function stubOf(item) {
  const number = String(item.line_number ?? "");
  const kind = words.modes[item.mode] ?? words.modes.bus;
  return { $class: number.length > 3 ? "long" : "", kind: `${kind}, `, number };
}

/**
 * How fresh a live arrival's data is: live, aging, old, or planned (no
 * vehicle seen), from the server's trust and data age; older results
 * without them are read from the vehicle and the times.
 */
function freshness({ arrival, data }) {
  const estimated = arrival.trust === "estimated";
  if (arrival.trust === "planned" || (!arrival.trust && !arrival.vehicle && !arrival.recorded_at)) {
    return { kind: "planned", estimated };
  }
  let minutes;
  if (typeof arrival.data_age_seconds === "number") {
    minutes = Math.floor(arrival.data_age_seconds / 60);
  } else {
    const seen = arrival.recorded_at ?? clockOf(data.source_timestamp);
    const age = minutesBetween({ from: seen, to: clockOf(data.now) }) ?? 0;
    // A clock a minute ahead of "now" is the same minute, not a day old.
    minutes = age > 720 ? 0 : age;
  }
  // An estimate from where a vehicle last reported is never as sure as a live prediction.
  if (minutes < 1 && !estimated) {
    return { kind: "live", minutes, estimated };
  }
  if (minutes <= 4) {
    return { kind: "aging", minutes, estimated };
  }
  return { kind: "old", minutes, estimated };
}

/** How sure a time is, in words: what its colour means. */
function trustWords(age) {
  if (age.kind === "planned") {
    return words.trust.planned;
  }
  return [
    words.trust[age.kind],
    age.estimated ? words.estimatedData : "",
    age.minutes >= 1 ? words.updated(age.minutes) : "",
  ]
    .filter(Boolean)
    .join(", ");
}

/** The time of an arrival: the minutes, the planned time where it helps, and how fresh it is. */
function timeOf({ arrival, group, age }) {
  if (arrival.cancelled) {
    return { minutes: arrival.eta, unit: null, clock: null, states: [words.cancelled], sure: null };
  }
  const isTrain = group.mode === "rail";
  const moved = arrival.planned && arrival.planned !== arrival.eta;
  // A train always has its planned time under it; a bus only when it is over 2 minutes off.
  const tells = isTrain || (moved && Math.abs(arrival.delay_minutes ?? 0) > 2);
  // The colour says how sure the time is; the words are for screen readers and on hover, with the clock.
  const sure = tells ? trustWords(age) : `${arrival.eta}, ${trustWords(age)}`;
  return {
    $: { title: sure },
    $class: age.kind,
    minutes: arrival.minutes <= 0 ? words.now : arrival.minutes,
    unit: arrival.minutes > 0,
    clock: tells && { moved: moved && { planned: arrival.planned }, expected: arrival.eta },
    states: null,
    sure: ` ${sure}.`,
  };
}

/**
 * A place and its city ("Reading, Tel Aviv Yafo"), apart. A city that the place says already ("Bat Yam, Bat Yam")
 * is left out, and so is what the feed adds for the driver ("/Disembark").
 */
function placeOf(name) {
  const comma = name.lastIndexOf(", ");
  if (comma < 0) {
    return { place: name, city: "" };
  }
  const place = shortPlace(name);
  const city = name.slice(comma + 2).trim();
  const isSaid = city.startsWith(place) || place.startsWith(city);
  // A long name may break after its slash, before any word is cut.
  return { place: place.replaceAll("/", "/\u200b"), city: isSaid ? "" : city };
}

/** One bus or train on the live board. */
function liveRow({ group, arrival, data }) {
  const trip = arrivalTrip({ group, arrival, data });
  const opens = opensTrip(trip);
  const { place, city } = placeOf(
    local({ hebrew: group.destination, english: group.destination_en }),
  );
  const there = arrival.arrives_at_to_stop ? words.there(arrival.arrives_at_to_stop) : "";
  return {
    ...rowOf({
      trip,
      opens,
      className: stock(group.mode) + (arrival.cancelled ? " cancelled" : ""),
    }),
    stub: { ...stubOf(group), ...wagonOf(group.mode) },
    to: { name: nameOf({ name: place, trip, opens }), notes: [city, there].filter(Boolean) },
    time: timeOf({ arrival, group, age: freshness({ arrival, data }) }),
  };
}

/** The trip of a live arrival: by its planned time here, or without one by the time it is expected. */
function arrivalTrip({ group, arrival, data }) {
  const time = arrival.planned ?? arrival.eta;
  return {
    args: { line_ref: group.line_ref, stop_code: data.stop?.stop_code, time },
    line: { ...group, to: group.destination, to_en: group.destination_en },
    stop: data.stop,
    time,
    cancelled: arrival.cancelled === true,
  };
}

/** Whether a trip can be opened: the view may call tools, and its run is known. */
function opensTrip(trip) {
  return Boolean(canCallTools && trip.args.line_ref && trip.args.time);
}

/** A board's row, which opens its trip where it can: all of it for a finger, and its name for a keyboard. */
function rowOf({ trip, opens, className }) {
  if (!opens) {
    return { $class: className };
  }
  return {
    $class: `${className} tap`,
    $click: () => {
      if (!controls.busy) {
        void openTrip(trip);
      }
    },
  };
}

/** Where a row goes: a button when the row opens its trip, and plain words when it can't. */
function nameOf({ name, trip, opens }) {
  const key = `${trip.args.line_ref} ${trip.args.time}`;
  return opens ? { open: { $: { "data-opens": key }, place: name } } : name;
}

/**
 * What is over a board: the stop, large, and in small words the street after the slash in its name, its code
 * and where to, with a way to the full screen where there is one. Without buttons, the hours of a timetable too.
 */
function headOf({ data, hasFull }) {
  const [name, ...street] = stopName(data.stop).split("/");
  return {
    name: { $class: /\d/.test(name) ? "" : "display", $text: name },
    about: [
      street.join("/"),
      data.stop?.stop_code,
      data.to_stop ? words.toward(stopName(data.to_stop)) : "",
      !controls.args && Array.isArray(data.departures) ? whenText(data) : "",
    ]
      .filter(Boolean)
      .join(" · "),
    full: hasFull && {
      $: { "aria-label": words.fullScreen, title: words.fullScreen },
      $click: () => void requestMode("fullscreen"),
    },
  };
}

/** Ask the host for a display mode; it answers with the one it set, which may be another. */
async function requestMode(mode) {
  try {
    const result = window.openai?.requestDisplayMode
      ? await window.openai.requestDisplayMode({ mode })
      : await request({ method: "ui/request-display-mode", params: { mode } });
    setMode(result?.mode ?? display.mode);
  } catch {
    // The host said no: the board stays as it is.
  }
}

/** Draw the view for the mode it is shown in. */
function setMode(mode) {
  if (!mode || mode === display.mode) {
    return;
  }
  display.mode = mode;
  document.body.classList.toggle("fullscreen", mode === "fullscreen");
  if (lastResult) {
    live.since = Date.now();
    redraw();
    app.querySelector(".icon-button")?.focus();
  }
}

/** The time now by the server's clock, which goes on between its answers. */
function clockNow(data) {
  const start = minutesOf(clockOf(data.now)) ?? 0;
  const seconds = Number(/T\d{2}:\d{2}:(\d{2})/.exec(data.now ?? "")?.[1] ?? 0);
  const passed = Math.floor((seconds + (Date.now() - receivedAt) / 1000) / 60);
  return clockText((start + passed) % 1440);
}

/** One arrival on the full screen: its line, where it goes, and how soon. */
function signRow({ group, arrival, data }) {
  const trip = arrivalTrip({ group, arrival, data });
  const age = freshness({ arrival, data });
  const isPlanned = age.kind === "planned";
  const isNow = !isPlanned && arrival.minutes <= 0;
  const stub = stubOf(group);
  // A long name may break after its slash, before any word is cut.
  const name =
    shortPlace(local({ hebrew: group.destination, english: group.destination_en })) ?? "";
  const row = {
    stub: { ...stub, $class: stub.number.length > 2 ? "long" : "" },
    to: name.replaceAll("/", "/\u200b"),
    soon: {
      $class: isPlanned ? "" : age.kind,
      when: isPlanned ? arrival.eta : isNow ? words.now : arrival.minutes,
      unit: !isPlanned && !isNow,
      by: isPlanned && words.timetable,
    },
  };
  const opens = canCallTools &&
    trip.args.line_ref && {
      ...row,
      $: { "data-opens": `${trip.args.line_ref} ${trip.time}` },
      $click: () => void openTrip(trip),
    };
  return { $class: stock(group.mode), opens, plain: !opens && row };
}

/** A stop's live board as a station sign: every arrival by time, large, with a clock. */
function signBoard(data) {
  const arrivals = (data.lines ?? [])
    .flatMap((group) => (group.arrivals ?? []).map((arrival) => ({ group, arrival, data })))
    .filter(({ arrival }) => !arrival.cancelled)
    .toSorted((first, second) => first.arrival.minutes - second.arrival.minutes);
  const { lead } = liveBoardStatus({ ...data, lines: [] });
  return draw({
    id: "full-screen",
    data: {
      back: backOf(),
      sign: {
        name: stopName(data.stop),
        lead: `${lead.replace(/\.$/, "")}. ${words.keepsUp}`,
        clock: clockNow(data),
        leave: {
          $: { "aria-label": words.leaveFull, title: words.leaveFull },
          $click: () => void requestMode("inline"),
        },
        rows: arrivals.slice(0, SIGN_MOST).map(signRow),
      },
      nothing: arrivals.length === 0 && nothingOf(data),
      ...(arrivals.length > 0 ? endingOf() : NO_ENDING),
    },
  });
}

/** A sign is read, not scrolled: take off the last rows that don't fit the screen. */
function fitSign() {
  const rows = [...app.querySelectorAll(".sign li")].slice(SIGN_LEAST);
  const over = rows.filter((row) => row.getBoundingClientRect().bottom > window.innerHeight);
  for (const row of over) {
    row.remove();
  }
}

/** Today's date (YYYY-MM-DD) and the clock's minutes, from a live board's "now". */
function nowOf(data) {
  return { date: String(data.now ?? "").slice(0, 10), minutes: minutesOf(clockOf(data.now)) };
}

/** "HH:MM–HH:MM", kept left to right in Hebrew. */
function rangeText({ start, end }) {
  return ltr(`${clockText(start)}–${clockText(end)}`);
}

/** Where a planned board starts: a date and a minute of it (back into yesterday when negative). */
function startAt({ date, start }) {
  if (start < 0) {
    return { date: dayAfter({ date, days: -1 }), start: start + 1440 };
  }
  if (start >= 1440) {
    return { date: dayAfter({ date, days: 1 }), start: start - 1440 };
  }
  return { date, start };
}

/** The rows of a timetable, in order: the date and time of each. */
function tripTimes(data) {
  return data.departures.map((departure) => ({
    date: departure.next_day ? dayAfter({ date: data.date, days: 1 }) : data.date,
    time: departure.time,
  }));
}

/** The hours a timetable shows, and where it goes on: after its last trip when it was cut there, else its end. */
function hoursOf(data) {
  const start = minutesOf(data.from) ?? 0;
  const end = minutesOf(data.to) ?? 0;
  const times = tripTimes(data);
  const last = times.at(-1);
  const isCut = last && (data.trips || (data.count ?? times.length) > times.length);
  const length = (end - start + 1440) % 1440 || 1440;
  return {
    text: rangeText({
      start: data.trips && last ? minutesOf(times[0].time) : start,
      end: isCut ? minutesOf(last.time) : end,
    }),
    next: isCut
      ? startAt({ date: last.date, start: minutesOf(last.time) + 1 })
      : startAt({ date: data.date, start: start + length }),
  };
}

/** Today's date (YYYY-MM-DD) by the server, or by this device in Israel when an older answer doesn't say. */
function todayOf(data) {
  return (
    nowOf(data).date ||
    new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(new Date())
  );
}

/** When a board is about: now, or a day and its hours. */
function whenText(data) {
  if (!Array.isArray(data.departures)) {
    return words.now;
  }
  return `${dayLabel({ date: data.date, today: todayOf(data) })}, ${hoursOf(data).text}`;
}

/** A button that says what the board shows now, and opens or closes what else there is. */
function askOf({ name, label }) {
  return {
    $: { "aria-expanded": String(controls.open === name), "data-ask": name },
    label,
    $click: () => {
      controls.open = controls.open === name ? undefined : name;
      controls.day = undefined;
      redraw();
    },
  };
}

/** The days and hours to pick from. A picked hour shows its board and closes them. */
function timeChoices(data) {
  const { planned: _planned, date: _date, from_time: _from, ...now } = controls.args;
  const isLive = !Array.isArray(data.departures);
  const today = todayOf(data);
  const day = controls.day ?? (isLive ? today : data.date);
  const week = Array.from({ length: DAYS }, (_unused, index) =>
    dayAfter({ date: today, days: index }),
  );
  const days = [...new Set([...week, day])].toSorted();
  // What is left of today, and all of another day.
  const first = day === today ? Math.floor((nowOf(data).minutes ?? -1) / 60) + 1 : 0;
  const hours = Array.from({ length: 24 - first }, (_unused, index) =>
    clockText((first + index) * 60),
  );
  const planned = { ...now, planned: true };
  return [
    {
      $: { "aria-label": words.days },
      chips: days.map((date) =>
        chipOf({
          ask: "when",
          label: dayLabel({ date, today }),
          isPicked: date === day,
          // A timetable moves to the day at once; from now, the day first needs an hour.
          act: isLive
            ? () => {
                controls.day = date;
                redraw();
              }
            : () => showBoard({ args: { ...controls.args, date }, open: "when" }),
        }),
      ),
    },
    {
      $: { "aria-label": words.hours },
      chips: [
        ...(day === today
          ? [chipOf({ ask: "when", label: words.now, isPicked: isLive, act: () => showNow(now) })]
          : []),
        ...hours.map((hour) =>
          chipOf({
            ask: "when",
            label: hour,
            isPicked: !isLive && day === data.date && hour === data.from,
            act: () => showBoard({ args: { ...planned, date: day, from_time: hour } }),
          }),
        ),
      ],
    },
  ];
}

/** The live board from inside the choices: loaded, unless it shows already. */
async function showNow(args) {
  if (controls.args?.planned) {
    await showBoard({ args });
    return;
  }
  controls.open = undefined;
  redraw();
}

/** The lines to pick from: one of them, or all. */
function lineChoices() {
  const { args } = controls;
  const keep = args.planned ? { planned: true, date: args.date, from_time: args.from_time } : {};
  const base = {
    stop_code: args.stop_code,
    to_stop: args.to_stop,
    language: args.language,
    ...keep,
  };
  return [
    {
      $: { "aria-label": words.lines },
      chips: [
        chipOf({
          ask: "line",
          label: words.allLines,
          isPicked: !args.line && !args.line_ref,
          act: () => showBoard({ args: base }),
        }),
        // A picked line shows its next trips, whatever the hour; all lines show the hour.
        ...controls.allLines.map((line) =>
          chipOf({
            ask: "line",
            label: line,
            isPicked: args.line === line,
            act: () => showBoard({ args: { ...base, line, trips: LINE_TRIPS } }),
          }),
        ),
      ],
    },
  ];
}

/** What a board shows now, the time and the line, each behind a button; nothing when the view can't ask for more. */
function picksOf(data) {
  const { args, open, allLines } = controls;
  if (!args) {
    return null;
  }
  const { planned: _planned, date: _date, from_time: _from, ...now } = args;
  const line = data.filter?.line ?? args.line;
  const hasLines = allLines.length > 1 || Boolean(line || args.line_ref);
  return {
    asks: [
      askOf({ name: "when", label: whenText(data) }),
      ...(hasLines
        ? [askOf({ name: "line", label: line ? words.lineName(line) : words.allLines })]
        : []),
    ],
    toNow: args.planned && {
      $: { "data-ask": "when" },
      $text: words.toNow,
      $click: pressing(() => showBoard({ args: now })),
    },
    choices:
      (open === "when" && { rows: timeChoices(data) }) ||
      (open === "line" && hasLines && { rows: lineChoices() }),
  };
}

/** What a live board's times rest on: the vehicles, or the timetable while there is nothing newer. */
function liveBoardStatus(data) {
  if (data.live_data_unavailable) {
    return { lead: words.status.unavailable, kind: "old" };
  }
  if (data.planned_fallback) {
    return { lead: words.status.behind(data.live_data_behind_minutes), kind: "aging" };
  }
  return { lead: data.estimated ? words.status.estimated : words.status.live, kind: "live" };
}

/** What a live board says about its data: nothing, unless it shows the timetable in place of live times. */
function fallbackOf(data) {
  if (!data.live_data_unavailable && !data.planned_fallback) {
    return null;
  }
  const action = canCallTools && live.args ? { label: words.tryNow, act: refresh } : null;
  return statusOf({ ...liveBoardStatus(data), rest: words.status.fallback, action });
}

/** The line over the rows that says what the board shows and why, with what to do about it. */
function statusOf({ lead, rest, kind = "", action = null }) {
  return {
    lead: { $class: kind, $text: lead },
    stop: /[.!?]$/.test(lead) ? " " : ". ",
    text: rest,
    action: action && { $text: action.label, $click: pressing(action.act) },
  };
}

/** Why a board has nothing in its hours, the next trip, and what to tap. */
function nothingOf(data) {
  const isLive = !Array.isArray(data.departures);
  const when = data.trips
    ? words.when.day
    : isLive
      ? words.when.hour
      : words.when.range({ from: data.from, to: data.to });
  const next = data.next_departure;
  // A live board can be empty while the timetable has a trip within its hour: then live times are what is missing.
  const now = isLive ? nowOf(data) : undefined;
  const untilNext =
    now && next?.time && next.date === now.date
      ? minutesOf(next.time) - (now.minutes ?? 0)
      : undefined;
  const inWindow = untilNext !== undefined && untilNext <= (data.window_minutes ?? 60);
  const { line, line_ref: ref, trips: _trips, ...allLines } = controls.args ?? {};
  const from = next?.time && { planned: true, date: next.date, from_time: next.time };
  const buttons = [
    controls.args && from && [words.showFrom(next.time), { ...controls.args, ...from }],
    (line || ref) && [words.allLines, allLines],
  ]
    .filter(Boolean)
    .map(([label, args]) => ({ $text: label, $click: pressing(() => showBoard({ args })) }));
  const today = isLive ? nowOf(data).date : data.date;
  return {
    why: inWindow
      ? words.noLiveTimes
      : words.noTrips({
          line: data.filter?.line,
          toStop: data.to_stop ? stopName(data.to_stop) : undefined,
          when,
        }),
    next: next?.time
      ? words.nextTrip({ time: next.time, day: next.date === today ? "" : dateText(next.date) })
      : next === null && words.noneInDay,
    actions: buttons.length > 0 && { buttons },
  };
}

/**
 * Show only the first rows of a long table, with a button after it that shows them all and folds
 * them again. A short one has no button: hiding one or two rows behind it saves nothing. What comes `after` the
 * table waits until all of it shows.
 */
function foldRows({ screen, table, button, after }) {
  const rows = [...screen.querySelectorAll(`[data-part="${table}"] [data-part="rows"]`)];
  const toggle = screen.querySelector(`[data-part="${button}"]`);
  if (rows.length <= ROW_LIMIT + 2) {
    toggle.remove();
    return;
  }
  const update = () => {
    const isOpen = openTables.has(table);
    rows.forEach((row, index) => {
      row.hidden = !isOpen && index >= ROW_LIMIT;
    });
    if (after) {
      after.hidden = !isOpen;
    }
    toggle.textContent = isOpen ? words.showFewer : words.showAll(rows.length);
    toggle.setAttribute("aria-expanded", String(isOpen));
    reportSize();
  };
  toggle.addEventListener("click", () => {
    if (!openTables.delete(table)) {
      openTables.add(table);
    }
    update();
  });
  update();
}

/** A stop's board: what is over it, its live rows, its planned ones, and what stands in place of both. */
function stopScreen({ data, hasFull, status: rests, live: liveTable, planned, later, ending }) {
  // The timetable's trips after the live ones of a picked line are few, and go on in the same list.
  const goesOn = Boolean(liveTable && planned);
  const screen = draw({
    id: "stop",
    data: {
      back: backOf(),
      head: headOf({ data, hasFull }),
      picks: picksOf(data),
      failed: controls.failed,
      status: rests,
      live: liveTable,
      planned: planned && { $class: goesOn ? "goes-on" : "", ...planned },
      later,
      nothing: !liveTable && !planned && nothingOf(data),
      ...ending,
    },
  });
  foldRows({ screen, table: "live", button: "moreLive" });
  foldRows({
    screen,
    table: "planned",
    button: "morePlanned",
    after: screen.querySelector('[data-part="later"]'),
  });
  return screen;
}

/** Which arrivals of a line have a row: all of a picked line's, else its next, and after a cancelled one the next that runs. */
function shownArrivals({ group, isPicked }) {
  if (isPicked) {
    return group.arrivals;
  }
  const [first, ...rest] = group.arrivals;
  const running = first.cancelled ? rest.find((arrival) => !arrival.cancelled) : undefined;
  return running ? [first, running] : [first];
}

/** The live board of a stop: now, or the next trips of a picked line. */
function liveBoard(data) {
  const isPicked = Boolean(data.trips || data.filter?.line || data.filter?.line_ref);
  const rows = (data.lines ?? [])
    .filter((group) => group.arrivals?.length)
    .flatMap((group) =>
      shownArrivals({ group, isPicked }).map((arrival) => ({ group, arrival, data })),
    )
    .toSorted((first, second) => first.arrival.minutes - second.arrival.minutes);
  const later = data.upcoming ?? [];
  return stopScreen({
    data,
    hasFull: display.modes.includes("fullscreen"),
    status: fallbackOf(data),
    // No key to the colours: riders know them from apps like Moovit, and each time's words are on it.
    live: rows.length > 0 && {
      caption: words.live,
      headers: headersOf(words.arrives),
      rows: rows.map(liveRow),
    },
    planned: later.length > 0 && plannedTable({ departures: later, data }),
    later: null,
    ending: endingOf(),
  });
}

/** The words of a board's columns, which are only read out. */
function headersOf(when) {
  return [words.line, words.to, when].map((word) => ({ word }));
}

/** One planned departure: line, destination, time and platform. */
function plannedRow({ departure, data }) {
  const day = departure.date ?? data.date;
  const trip = {
    args: defined({
      line_ref: departure.line_ref,
      stop_code: data.stop?.stop_code,
      time: departure.time,
      date: departure.next_day && day ? dayAfter({ date: day, days: 1 }) : day,
    }),
    line: departure,
    stop: data.stop,
    time: departure.time,
  };
  const opens = opensTrip(trip);
  const { place, city } = placeOf(local({ hebrew: departure.to, english: departure.to_en }));
  const notes = [
    city,
    departure.arrives_at_to_stop ? words.there(departure.arrives_at_to_stop) : "",
    departure.drop_off_only ? words.dropOff : "",
    departure.boarding_only ? words.boarding : "",
  ].filter(Boolean);
  const states = [
    departure.next_day ? words.nextDay : "",
    departure.platform ? `${words.platform} ${departure.platform}` : "",
  ].filter(Boolean);
  return {
    ...rowOf({ trip, opens, className: stock(departure.mode) }),
    stub: { ...stubOf(departure), ...wagonOf(departure.mode) },
    to: { name: nameOf({ name: place, trip, opens }), notes },
    time: { minutes: departure.time, unit: null, clock: null, states, sure: null },
  };
}

/** The planned departures of a board, in a table. */
function plannedTable({ departures, data }) {
  return {
    caption: words.planned,
    headers: headersOf(words.departs),
    rows: departures.map((departure) => plannedRow({ departure, data })),
  };
}

/** The planned timetable of a stop, with a way to what leaves after it. */
function plannedBoard(data) {
  const { departures } = data;
  const { next } = hoursOf(data);
  const from = clockText(next.start);
  return stopScreen({
    data,
    hasFull: false,
    status: null,
    live: null,
    planned: departures.length > 0 && plannedTable({ departures, data }),
    later: departures.length > 0 &&
      controls.args && {
        $text: words.moreFrom(from),
        $click: pressing(() =>
          showBoard({
            args: { ...controls.args, planned: true, date: next.date, from_time: from },
          }),
        ),
      },
    ending: NO_ENDING,
  });
}

/** The page on top, or undefined when the model's own result shows. */
function topPage() {
  return pages.at(-1);
}

/** What the model's own result shows, by the name of its way back. */
function kindOf(data) {
  if (isRoutes(data)) {
    return data.ways.length === 1 ? "route" : "routes";
  }
  return isLine(data) ? "line" : "board";
}

/** Whether a page is drawn from data of its own, and not from the last result. */
function hasOwnData(page) {
  return page?.kind === "trip" || page?.kind === "line";
}

/** The way back to what is under a page; nothing when no page is open. */
function backOf() {
  const page = topPage();
  if (!page) {
    return null;
  }
  const beneath = resultData(page.under?.result ?? lastResult);
  const labels = {
    trip: words.back,
    line: words.backToMap,
    board: words.backToBoard,
    route: words.backToRoute,
    routes: words.backToRoutes,
  };
  const label = labels[pages.at(-2)?.kind ?? kindOf(beneath)];
  return { label, $click: goBack };
}

/** Close the page on top and bring what was under it up to date. */
function goBack() {
  const page = pages.pop();
  if (page.under) {
    lastResult = page.under.result;
    controls.args = argsOf(resultData(lastResult));
    controls.allLines = page.under.allLines;
    controls.failed = false;
  }
  startLive();
  redraw();
  window.scrollTo(0, page.scroll);
  const opener = [...app.querySelectorAll("[data-opens]")].find(
    (button) => button.dataset.opens === page.opener,
  );
  opener?.focus({ preventScroll: true });
  if (live.args) {
    void refresh();
  }
}

/** Put the keyboard and screen reader on the title of what is shown. */
function focusTitle() {
  const heading = app.querySelector("h1");
  if (heading) {
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }
}

/** A page just opened: its top in sight, and the focus on its title. */
function showTop() {
  focusTitle();
  window.scrollTo(0, 0);
}

/** Open a trip over what shows: at once with what is known of it, then with its stops. */
async function openTrip({ args, line, stop, time, cancelled }) {
  await openPage({
    kind: "trip",
    tool: "refresh_trip",
    args,
    line,
    stop,
    time,
    cancelled,
    opener: `${args.line_ref} ${args.time}`,
  });
}

/** Open a trip's line on the map, with the trip's vehicle picked. */
async function openLine({ line, picked }) {
  await openPage({
    kind: "line",
    tool: "refresh_line_map",
    args: { line_ref: line.line_ref },
    line,
    picked,
    opener: "line",
  });
}

/** Put a page on top and load it. */
async function openPage(page) {
  const opened = { ...page, scroll: window.scrollY, open: new Set() };
  pages.push(opened);
  await loadPage(opened);
}

/** Ask for a page's data, or for it again after a failure. */
async function loadPage(page) {
  page.failed = false;
  startLive();
  redraw();
  showTop();
  status.textContent = words.loading;
  try {
    const data = resultData(await callTool({ name: page.tool, args: page.args }));
    if (!Array.isArray(data?.stops)) {
      throw new Error("load failed");
    }
    keepPage({ page, data });
  } catch {
    page.failed = true;
  }
  status.textContent = "";
  if (topPage() === page) {
    startLive();
    redraw();
  }
}

/** Keep a page's fresh data. */
function keepPage({ page, data }) {
  if (page.kind === "trip") {
    keepTrip({ page, data });
  } else {
    page.data = data;
  }
}

/** Keep a trip's fresh data, and ask from now on for exactly that run: by its start, not a stop's time. */
function keepTrip({ page, data }) {
  // The server has the timetable, not the cancellation the board showed: only planned times then.
  page.data = page.cancelled
    ? {
        ...data,
        trust: "planned",
        stops: data.stops.map(({ expected: _expected, passed: _passed, ...stop }) => stop),
      }
    : data;
  page.args = defined({
    line_ref: data.line?.line_ref ?? page.args.line_ref,
    time: data.departs,
    date: data.date,
  });
}

/** Open the board of a stop of a trip; the reader's own stop is the board already under it. */
async function openStop(code) {
  const page = topPage();
  if (controls.busy || !canCallTools) {
    return;
  }
  if (page?.stop?.stop_code === code) {
    goBack();
    return;
  }
  controls.busy = true;
  app.setAttribute("aria-busy", "true");
  status.textContent = words.loading;
  try {
    const result = await callTool({
      name: "refresh_stop_board",
      args: defined({ stop_code: code, language: controls.args?.language }),
    });
    if (!result || result.isError || !argsOf(resultData(result))) {
      throw new Error("load failed");
    }
    if (topPage() === page) {
      pages.push({
        kind: "board",
        scroll: window.scrollY,
        under: { result: lastResult, allLines: controls.allLines },
      });
      controls.allLines = [];
      render({ result, fromControls: true });
      showTop();
    }
  } catch {
    stopFailed = true;
    redraw();
    stopFailed = false;
  } finally {
    controls.busy = false;
    app.removeAttribute("aria-busy");
    status.textContent = "";
  }
}

/** How late or early a vehicle runs, in words. */
function lateWords(minutes) {
  if (minutes > 0) {
    return words.late(minutes);
  }
  return minutes < 0 ? words.early(-minutes) : words.onTime;
}

/** How long ago a vehicle reported, in words. */
function seenWords(seconds) {
  const minutes = Math.floor((seconds ?? 0) / 60);
  if (minutes < 1) {
    return words.seenNow;
  }
  return minutes === 1 ? words.seenMinuteAgo : words.updated(minutes);
}

/** What the page needs to know of a run beyond its data: where the vehicle was, and how fresh that is. */
function runOf(page) {
  const data = page.data;
  const seen = page.cancelled ? undefined : data.last_seen;
  const seq = (seen?.at_stop ?? seen?.after_stop)?.seq;
  const index = data.stops.findIndex((stop) => stop.seq === seq);
  const known = data.state !== "finished" && index >= 0;
  return {
    data,
    mode: data.line?.mode,
    seen: known ? seen : undefined,
    seenAt: known ? index : -1,
    // Without a recent position the times are the timetable's, in black.
    kind:
      data.trust === "estimated"
        ? freshness({
            arrival: { trust: "estimated", data_age_seconds: data.data_age_seconds },
            data,
          }).kind
        : "planned",
    mine: yourStopIndex(page),
  };
}

/** Index of the reader's stop on a run; a line that comes back to a stop has it twice, so by its time too. */
function yourStopIndex(page) {
  const stops = page.data.stops;
  const code = page.stop?.stop_code;
  const exact = stops.findIndex((stop) => stop.stop_code === code && stop.planned === page.time);
  return exact >= 0 ? exact : stops.findIndex((stop) => stop.stop_code === code);
}

/** When a run is at a stop: the time, and the planned one struck through when it moved. */
function timeAtStop({ stop, run }) {
  const time = stop.expected ?? stop.planned;
  const moved = Math.abs(((minutesOf(time) - minutesOf(stop.planned) + 2160) % 1440) - 720);
  const tells = moved > 2 || (moved > 0 && run.mode === "rail");
  return {
    $class: stop.expected ? run.kind : "",
    moved: tells ? { planned: stop.planned } : null,
    clock: time,
  };
}

/** The reader's stop over the run's stops: how long until the vehicle is there. */
function yourStopOf(run) {
  const stop = run.data.stops[run.mine];
  if (!stop) {
    return null;
  }
  const kind = stop.expected ? run.kind : "";
  if (stop.passed) {
    return { name: stopName(stop), when: { $class: kind, $text: words.passedAt(stop.planned) } };
  }
  const now = nowOf(run.data);
  const left = minutesBetween({
    from: clockText(now.minutes ?? 0),
    to: stop.expected ?? stop.planned,
  });
  // Minutes only for a trip of the coming hour: a planned one may be of another day.
  const isSoon = run.data.date === now.date && left <= 60;
  return {
    name: stopName(stop),
    when: {
      $class: kind,
      minutes: isSoon && (left === 0 ? words.now : String(left)),
      unit: isSoon && left > 0,
      time: timeAtStop({ stop, run }),
    },
  };
}

/** What a trip's times rest on, over its stops. */
function tripStatus({ run, cancelled }) {
  if (run.data.trust === "estimated" && run.seen) {
    const place = run.seen.at_stop ?? run.seen.after_stop;
    return {
      lead: lateWords(run.data.delay_minutes ?? 0),
      rest: words.lastSeen(stopName(place)),
      kind: run.kind,
    };
  }
  const [lead, rest] = words.tripState[cancelled ? "cancelled" : run.data.state];
  return { lead, rest };
}

/** One stop of a run; tapping it opens that stop's board. */
function runStop({ stop, index, run }) {
  const isMine = index === run.mine;
  const isLast = index === run.data.stops.length - 1;
  const notes = [
    stop.platform ? `${words.platform} ${stop.platform}` : "",
    stop.drop_off_only ? words.dropOff : "",
    stop.boarding_only ? words.boarding : "",
    stop.next_day ? words.nextDay : "",
  ].filter(Boolean);
  return {
    $class: `${stop.passed ? "gone" : ""} ${isMine ? "yours" : ""}`,
    mark: { $: { class: index <= run.seenAt ? "hole" : "ahead" } },
    opens: {
      $click: () => void openStop(stop.stop_code),
      about: isMine ? words.yourStop : isLast && words.lastStop,
      name: stopName(stop),
      notes: notes.length > 0 && notes.join(" · "),
    },
    plain: null,
    time: !stop.passed && timeAtStop({ stop, run }),
    was: stop.passed && stop.planned,
  };
}

/** The name of a vehicle's drawing: a bus, a share taxi, or a train for everything on rails. */
function vehicleIcon(mode) {
  const kind = stock(mode);
  if (kind === "share_taxi") {
    return "taxi";
  }
  return kind === "bus" ? "bus" : "train";
}

/** The drawing of a vehicle: its own stays, and the other two go. */
function wagonOf(mode) {
  const icon = vehicleIcon(mode);
  return { bus: icon === "bus", taxi: icon === "taxi", train: icon === "train" };
}

/** Where the vehicle was when it last reported, between the stops. */
function vehicleRow(run) {
  const { data_age_seconds: age, delay_minutes: delay } = run.seen;
  const { kind } = freshness({
    arrival: { trust: "estimated", data_age_seconds: age },
    data: run.data,
  });
  return {
    ...wagonOf(run.mode),
    here: {
      lead: words.here[run.mode] ?? words.here.bus,
      says: { $class: kind, $text: `${lateWords(delay ?? 0)}, ${seenWords(age)}` },
    },
    opens: null,
    plain: null,
  };
}

/** Stops folded into one row that opens them, under this name in the page's `open`. */
function foldedRow({ label, open, name }) {
  const unfold = () => {
    open.add(name);
    redraw();
  };
  return ["folds", { unfold: { $text: label, $click: unfold } }];
}

/**
 * Which stops of a run to fold: the ones long passed, and the ones far
 * past the reader's stop (or past the next ones, without it).
 */
function foldsOf({ run, open }) {
  const stops = run.data.stops;
  const last = stops.length - 1;
  const next = stops.findIndex((stop) => !stop.passed);
  const ahead = Math.max(run.seenAt + 1, next < 0 ? 0 : next);
  const until = Math.min(last, (run.mine >= ahead ? run.mine : ahead + 2) + 2);
  const finished = run.data.state === "finished";
  const before =
    finished || open.has("before") ? 0 : Math.max(0, run.seen ? run.seenAt : ahead - 1);
  return {
    // Folding a single stop saves nothing.
    before: before > 1 ? before : 0,
    after: finished || open.has("after") || last - until <= 2 ? last : until,
  };
}

/** A run's stops, standing on its strip, with the vehicle where it was last seen. */
function runList({ run, page }) {
  const { stops } = run.data;
  const last = stops.length - 1;
  const folds = foldsOf({ run, open: page.open });
  const rows = [];
  if (folds.before) {
    const label = run.seen ? words.passedStops(folds.before) : words.moreStops(folds.before);
    rows.push(foldedRow({ label, open: page.open, name: "before" }));
  }
  stops.forEach((stop, index) => {
    if (index === folds.after + 1 && index < last) {
      const label = words.moreStops(last - folds.after - 1);
      rows.push(foldedRow({ label, open: page.open, name: "after" }));
    }
    if (index >= folds.before && (index <= folds.after || index === last)) {
      rows.push(["stops", runStop({ stop, index, run })]);
    }
    if (run.seen && index === run.seenAt) {
      rows.push(["vehicles", vehicleRow(run)]);
    }
  });
  return { $class: stock(run.mode), $rows: rows };
}

/** Where a line goes, short enough for a title: without the city, and without "drop-off only" in the stop's name. */
function shortPlace(name) {
  return name.replace(/,[^,]*$/, "").replace(/\s*\/\s*(הורדה|Disembark|Drop-?off|Alight)$/i, "");
}

/** The line's stub, where it goes, and a line of details under that. */
function lineHead({ line, details }) {
  return {
    $class: stock(line.mode),
    stub: stubOf(line),
    to: shortPlace(local({ hebrew: line.to, english: line.to_en })),
    about: details.filter(Boolean).join(" · "),
  };
}

/** What stands in a page until its stops come: that they are coming, or that they didn't, with a way to try again. */
function waitingFor(page) {
  const again = { $text: words.tryAgain, $click: () => void loadPage(page) };
  return {
    failed: page.failed && { why: words.tripFailed, next: null, actions: { buttons: [again] } },
    coming: !page.failed,
    line: null,
    actions: null,
    notLoaded: null,
    ...NO_ENDING,
  };
}

/** The button that unfolds all of a page's stops, or folds them back. */
function allStopsOf({ state, folds, count }) {
  const all = folds.every((fold) => state.open.has(fold));
  return {
    $text: all ? words.fewerStops : words.allStops(count),
    $click: () => {
      state.open = new Set(all ? [] : folds);
      redraw();
    },
  };
}

/** Nothing at the end of a screen: it doesn't update itself. */
const NO_ENDING = { ended: null, refresh: null };

/** What is at the end of a screen that updates itself: that it stopped, with a way to go on, or that the last update failed. */
function endingOf() {
  if (!canCallTools || !live.args) {
    return NO_ENDING;
  }
  if (!live.paused) {
    return { ended: live.failures > 0 && words.refreshFailed, refresh: null };
  }
  const goOn = () => {
    live.since = Date.now();
    live.failures = 0;
    live.paused = false;
    void refresh();
  };
  return { ended: words.livePaused(live.pausedAfterMs / 60_000), refresh: { $click: goOn } };
}

/** The trip page: one run of a line, stop by stop, over the board it was opened from. */
function tripPage(page) {
  const { data } = page;
  const line = data?.line ?? page.line;
  const left =
    data && (data.state !== "not_started" && !page.cancelled ? words.leftAt : words.leavesAt);
  const top = {
    back: backOf(),
    head: lineHead({
      line,
      details: [operatorName(line.operator), left ? left(data.departs) : ""],
    }),
  };
  if (!data) {
    return draw({
      id: "trip",
      data: { ...top, yourStop: null, status: null, ...waitingFor(page) },
    });
  }
  const run = runOf(page);
  const folds = foldsOf({ run, open: new Set() });
  const hasFolds = folds.before > 0 || folds.after < data.stops.length - 1;
  // Back leads to the line's map when the trip was opened from it.
  const under = pages.at(-2) ?? { data: resultData(lastResult) };
  const isOverMap = isLine(under.data) && under.data.line.line_ref === line.line_ref;
  const picked = { trip: `${data.date} ${data.departs}` };
  return draw({
    id: "trip",
    data: {
      ...top,
      failed: null,
      coming: null,
      yourStop: yourStopOf(run),
      status: statusOf(tripStatus({ run, cancelled: page.cancelled })),
      line: runList({ run, page }),
      actions: {
        allStops:
          hasFolds &&
          allStopsOf({ state: page, folds: ["before", "after"], count: data.stops.length }),
        onMap: !isOverMap && {
          $: { "data-opens": "line" },
          $text: words.onMap(line.line_number),
          $click: () => void openLine({ line, picked }),
        },
      },
      notLoaded: stopFailed,
      ...endingOf(),
    },
  });
}

/** Whether a result is a line with its stops (a trip has times at them too). */
function isLine(data) {
  return Boolean(data?.line && Array.isArray(data.stops) && !data.departs);
}

/** The line's vehicles, each with the index of the stop it was at or last left. */
function vehiclesOf(data) {
  return (data.vehicles ?? []).map((vehicle) => {
    const seen = vehicle.at_stop ?? vehicle.after_stop;
    const exact = data.stops.findIndex(
      (stop) => stop.seq === seen?.seq && stop.stop_code === seen?.stop_code,
    );
    const seconds = (vehicle.age_minutes ?? 0) * 60;
    return {
      ...vehicle,
      index: exact >= 0 ? exact : nearestStop({ stops: data.stops, vehicle }),
      kind: freshness({ arrival: { trust: "estimated", data_age_seconds: seconds }, data }).kind,
      trip: `${vehicle.trip_date} ${vehicle.trip_scheduled_start}`,
      says: [
        vehicle.delay_minutes === undefined ? "" : lateWords(vehicle.delay_minutes),
        seenWords(seconds),
      ]
        .filter(Boolean)
        .join(", "),
    };
  });
}

/** Index of the stop nearest to a vehicle whose place on its run is not known. */
function nearestStop({ stops, vehicle }) {
  const east = Math.cos((vehicle.lat * Math.PI) / 180);
  const away = stops.map((stop) =>
    Math.hypot(stop.lat - vehicle.lat, (stop.lon - vehicle.lon) * east),
  );
  return away.indexOf(Math.min(...away.filter(Number.isFinite)));
}

/** Open the trip a vehicle is on. */
function openVehicle({ vehicle, line }) {
  void openTrip({
    args: {
      line_ref: line.line_ref,
      time: vehicle.trip_scheduled_start,
      date: vehicle.trip_date,
    },
    line,
  });
}

/** Whether a vehicle's trip can be opened: the view may call tools, and its run is known. */
function canOpen(vehicle) {
  return canCallTools && Boolean(vehicle.trip_scheduled_start && vehicle.trip_date);
}

/** One stop of the line; tapping it opens its board (the last one has none: nobody boards there). */
function lineStop({ data, index, picked }) {
  const stop = data.stops[index];
  const last = data.stops.length - 1;
  const notes = [
    stop.drop_off_only ? words.dropOff : "",
    stop.boarding_only ? words.boarding : "",
  ].filter(Boolean);
  const name = {
    about: null,
    name: stopName(stop),
    notes: notes.length > 0 && notes.join(" · "),
  };
  const opens = canCallTools && index < last;
  const minutes = stop.minutes_from_start;
  return {
    $class: `${index === 0 || index === last ? "end" : ""} ${picked ? "picked" : ""}`,
    opens: opens && { ...name, $click: () => void openStop(stop.stop_code) },
    plain: !opens && name,
    time: null,
    was: minutes !== undefined && `${minutes} ${words.inMinutes}`,
  };
}

/** A vehicle on the line, between the stops it is between. */
function lineVehicle({ vehicle, line, picked }) {
  const kind = words.modes[line.mode] ?? words.modes.bus;
  const ride = { $class: vehicle.kind, kind: `${kind}: `, says: vehicle.says };
  const opens = canOpen(vehicle);
  return {
    ...wagonOf(line.mode),
    $class: picked ? "picked" : "",
    here: null,
    opens: opens && {
      $: { "data-opens": `${line.line_ref} ${vehicle.trip_scheduled_start}` },
      $click: () => openVehicle({ vehicle, line }),
      ride,
    },
    plain: !opens && { ride },
  };
}

/** Which stops of a line to show: its ends, the picked one and those by a vehicle; the first few when it has none. */
function shownStops({ data, vehicles, state }) {
  const shown = new Set([0, data.stops.length - 1, state.picked?.stop]);
  for (const { index } of vehicles) {
    shown.add(index);
    shown.add(index + 1);
  }
  for (let index = 0; !vehicles.length && index < STOP_LIMIT; index += 1) {
    shown.add(index);
  }
  return shown;
}

/**
 * The line's stops on its strip, each vehicle in its place among them.
 * Stops with nothing near them are folded, so the vehicles stay close together.
 */
function lineList({ data, vehicles, state }) {
  const shown = shownStops({ data, vehicles, state });
  const rowOfStop = (index) => [
    "stops",
    lineStop({ data, index, picked: index === state.picked?.stop }),
  ];
  const rows = [];
  let folded = [];
  const closeFold = () => {
    const name = `from ${folded[0]}`;
    // Folding one or two stops saves nothing.
    if (folded.length < 3 || state.open.has(name) || state.open.has("all")) {
      rows.push(...folded.map(rowOfStop));
    } else {
      rows.push(foldedRow({ label: words.moreStops(folded.length), open: state.open, name }));
    }
    folded = [];
  };
  data.stops.forEach((_stop, index) => {
    if (!shown.has(index)) {
      folded.push(index);
      return;
    }
    closeFold();
    rows.push(rowOfStop(index));
    for (const vehicle of vehicles) {
      if (vehicle.index === index) {
        const picked = state.picked?.trip === vehicle.trip;
        rows.push(["vehicles", lineVehicle({ vehicle, line: data.line, picked })]);
      }
    }
  });
  return { $class: stock(data.line.mode), $rows: rows };
}

/** A line: where it goes, the map with its vehicles, and its stops with the vehicles between them. */
function lineView({ data, state }) {
  const { line, stops } = data;
  const vehicles = vehiclesOf(data);
  const hasMap = data.map?.features?.length > 1;
  const frame = hasMap && mapFrame({ box: data.map.bbox, width: mapWidth() });
  const screen = draw({
    id: "line",
    data: {
      back: backOf(),
      head: lineHead({
        line,
        details: [
          operatorName(line.operator),
          data.vehicles ? words.onWay({ count: vehicles.length, mode: stock(line.mode) }) : "",
          words.stops(stops.length),
          data.vehicles || data.live_data_unavailable ? "" : dateText(data.date),
        ],
      }),
      failed: null,
      coming: null,
      map: hasMap && mapOf({ data, vehicles, frame, picked: state.picked }),
      noVehicles: Boolean(data.live_data_unavailable || data.vehicles?.length === 0),
      line: lineList({ data, vehicles, state }),
      actions: stops.length > STOP_LIMIT + 2 && {
        allStops: allStopsOf({ state, folds: ["all"], count: stops.length }),
      },
      notLoaded: stopFailed,
      ...endingOf(),
    },
  });
  if (hasMap) {
    drawMap({ map: screen.querySelector(".map"), data, vehicles, frame, state });
  }
  return screen;
}

/** A line's map opened from one of its trips. */
function linePage(page) {
  if (page.data) {
    return lineView({ data: page.data, state: page });
  }
  return draw({
    id: "line",
    data: {
      back: backOf(),
      head: lineHead({ line: page.line, details: [operatorName(page.line.operator)] }),
      map: null,
      noVehicles: null,
      ...waitingFor(page),
    },
  });
}

/** Whether a result is ways to get somewhere, side by side. */
function isRoutes(data) {
  return Array.isArray(data?.ways);
}

/** What the reader opened of the ways: the page over the cards, or the whole view when there is one way. */
function openedRoute(data) {
  const page = topPage();
  if (page?.kind === "route") {
    return page;
  }
  return isRoutes(data) && data.ways.length === 1 ? routeState : undefined;
}

/** Whole days from one date (YYYY-MM-DD) to another. */
function daysBetween({ from, to }) {
  return Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
}

/** Minutes from now until a departure of a way leaves and gets there; below zero when that is past. */
function untilOf({ departure, data }) {
  const now = nowOf(data);
  const days = daysBetween({ from: now.date, to: departure.date ?? data.date });
  const leaves = days * 1440 + minutesOf(departure.leaves) - (now.minutes ?? 0);
  return { leaves, arrives: leaves + departure.minutes };
}

/** The rides of a departure, without the walks. */
function ridesOf(departure) {
  return departure.legs.filter((leg) => leg.line);
}

/** What tells a way's departures apart, whatever the vehicles do: when its first ride was to leave. */
function takenOf({ departure, data }) {
  const [first] = ridesOf(departure);
  return { time: first.leaves, date: first.date ?? departure.date ?? data.date };
}

/** The departure of a way that its card shows: the next one that runs. */
function nextOf(way) {
  const ahead = way.departures.filter((departure) => !departure.under_way);
  return (
    ahead.find((departure) => departure.status !== "cancelled") ?? ahead[0] ?? way.departures[0]
  );
}

/** The departure of a way that the reader has open, or the next one. */
function shownOf({ way, data, taken }) {
  return (
    way.departures.find((departure) => {
      const own = takenOf({ departure, data });
      return own.time === taken?.time && own.date === taken.date;
    }) ?? nextOf(way)
  );
}

/** The colour of a ride's times: how old its vehicle's report is, and none for the timetable's. */
function ageOfRide({ ride, data }) {
  const isPlanned = ride.trust === "planned" || ride.trust === "cancelled";
  return isPlanned ? "" : freshness({ arrival: ride, data }).kind;
}

/** The day of a departure that is not today's, in words. */
function dayOf({ departure, data }) {
  const date = departure.date ?? data.date;
  const days = daysBetween({ from: nowOf(data).date, to: date });
  if (days <= 0) {
    return "";
  }
  return days === 1 ? words.tomorrow : dateText(date);
}

/** When a departure leaves and gets there, each in the colour of its own data. */
function routeTimes({ departure, data }) {
  const rides = ridesOf(departure);
  const isOff = departure.status === "cancelled";
  return {
    $class: isOff ? "cancelled" : "",
    day: dayOf({ departure, data }),
    leaves: { $class: ageOfRide({ ride: rides[0], data }), $text: departure.leaves },
    arrives: { $class: ageOfRide({ ride: rides.at(-1), data }), $text: departure.arrives },
    cancelled: isOff,
  };
}

/** A whole departure as one torn ticket: a piece for each ride, as wide as it is long, and the walks. */
function ticketOf(departure) {
  return {
    $rows: departure.legs.map((leg) => {
      if (!leg.line) {
        return ["walks", { minutes: leg.walk_minutes, says: words.walking(leg.walk_minutes) }];
      }
      const { mode, line_number: number } = leg.line;
      return [
        "rides",
        {
          $: { style: `--long: ${leg.ride_minutes}` },
          $class: `${stock(mode)} ${leg.trust === "cancelled" ? "cancelled" : ""}`,
          ...wagonOf(mode),
          kind: words.modes[mode] ?? words.modes.bus,
          // A train's number is one run a day, which no rider goes by.
          number: mode !== "rail" && number,
        },
      ];
    }),
  };
}

/** A stop's name without its second half, for a sentence: "Acre Rail Station/Herzl" → "Acre Rail Station". */
function briefStop(stop) {
  return stopName(stop).split("/")[0];
}

/** What is wrong with a ride's change, in a whole sentence; nothing when it works. */
function changeWarning(ride) {
  const { change } = ride;
  if (!change || change.status === "ok") {
    return null;
  }
  return {
    text: words.changeTrouble[change.status]({
      name: briefStop(ride.from_stop),
      spare: change.spare_minutes,
      planned: change.instead_of,
      next: ride.expected_leaves ?? ride.leaves,
    }),
  };
}

/** The first ride of a departure whose change is tight, or lost; none when the whole departure is cancelled. */
function troubleOf(departure) {
  return departure.status === "cancelled"
    ? undefined
    : ridesOf(departure).find((ride) => ride.change && ride.change.status !== "ok");
}

/** What a way has over every other one: one thing at most, by what the server found in the numbers. */
function meritOf({ way, data }) {
  const merit = Object.keys(words.merits).find((name) => data[name] === way.way);
  return merit && words.merits[merit];
}

/** Changes and walking, in words. */
function routeFacts(departure) {
  return [words.changes(departure.changes), words.walking(departure.walk_minutes)];
}

/** A departure's time as one of several: with its day, when that is not today. */
function departureTime({ departure, data }) {
  return [dayOf({ departure, data }), departure.leaves].filter(Boolean).join(" ");
}

/** The card of one way: its next departure, and what else leaves. */
function routeCard({ way, data }) {
  const departure = nextOf(way);
  const isPick = way.way === data.pick?.way;
  const trouble = troubleOf(departure);
  const others = way.departures.filter((one) => one !== departure && !one.under_way);
  const gone = others.filter((one) => one.status === "cancelled");
  const later = others.filter((one) => one.status !== "cancelled");
  const open = () => openRoute({ way, taken: takenOf({ departure, data }) });
  return {
    $class: isPick ? "picked" : "",
    pick: isPick && words.pick,
    opens: {
      $: { "data-opens": `route ${way.way}` },
      $click: open,
      times: routeTimes({ departure, data }),
    },
    total: words.total(departure.minutes),
    ticket: ticketOf(departure),
    facts: routeFacts(departure).join(" · "),
    merit: meritOf({ way, data }),
    warning: trouble && changeWarning(trouble),
    reason: isPick && data.pick.reason,
    cancelled:
      gone.length > 0 && gone.map((one) => words.departureCancelled(one.leaves)).join(". "),
    later:
      later.length > 0 &&
      `${words.after}: ${later.map((one) => departureTime({ departure: one, data })).join(", ")}`,
  };
}

/** The ways that have a departure: the assistant's pick first, then by when each gets there. */
function routesInOrder(data) {
  const isPick = (way) => Number(way.way === data.pick?.way);
  const arrives = (way) => {
    const departure = nextOf(way);
    return departure.status === "cancelled"
      ? Number.POSITIVE_INFINITY
      : untilOf({ departure, data }).arrives;
  };
  return data.ways
    .filter((way) => way.departures.length)
    .toSorted(
      (first, second) =>
        isPick(second) - isPick(first) ||
        // Two that don't run are level: infinity less infinity is no number.
        arrives(first) - arrives(second) ||
        0,
    );
}

/** A way by its longest ride, as one would call it: "the route by train". */
function routeName(way) {
  const [longest] = ridesOf(nextOf(way)).toSorted(
    (first, second) => second.ride_minutes - first.ride_minutes,
  );
  return words.routeBy[stock(longest.line.mode)](longest.line.line_number);
}

/** The pick doesn't run as it was planned: what changed, and which way gets there first now. */
function pickNews(data) {
  const way = data.ways.find((one) => one.way === data.pick?.way);
  const first = way?.departures.find((departure) => !departure.under_way);
  const lost = first && troubleOf(first);
  const says = [];
  if (first?.status === "cancelled") {
    says.push(`${words.departureCancelled(first.leaves)}.`);
  } else if (first?.status === "missed" && first.planned_arrives) {
    says.push(
      words.arrivesLater({
        name: briefStop(lost.from_stop),
        planned: first.planned_arrives,
        now: first.arrives,
      }),
    );
  }
  const ahead = data.ways.find((one) => one.way === data.arrives_first);
  if (says.length && ahead && ahead !== way) {
    says.push(words.nowFirst({ route: routeName(ahead), time: nextOf(ahead).arrives }));
  }
  return says.length > 0 && statusOf({ lead: words.changed, rest: says.join(" ") });
}

/** Whether what shows of the ways can still change: something leaves within the hour, or is under way. */
function areMoving(data) {
  return data.ways.some((way) =>
    way.departures.some((departure) => {
      const until = untilOf({ departure, data });
      return until.leaves <= 60 && until.arrives >= 0;
    }),
  );
}

/** What the times along the ways rest on. */
function routesStatus(data) {
  const fallback = fallbackOf({
    ...data,
    planned_fallback: Boolean(data.live_data_behind_minutes),
  });
  if (fallback) {
    return fallback;
  }
  const [lead, rest] = areMoving(data) ? words.routesLive : words.routesPlanned;
  return statusOf({ lead, rest });
}

/** Where the ways go, and from where. */
function routesHead(data) {
  return {
    name: { $class: /\d/.test(data.to) ? "" : "display", $text: words.toPlace(data.to) },
    about: words.fromPlace(data.from),
  };
}

/** The ways side by side, or the one way that there is. */
function routesView(data) {
  const opened = openedRoute(data);
  const way = opened && data.ways.find((one) => one.way === (opened.way ?? 1));
  if (way?.departures.length) {
    return routePage({ way, data, state: opened });
  }
  const ways = routesInOrder(data);
  const missing = data.ways.length - ways.length;
  return draw({
    id: "routes",
    data: {
      head: routesHead(data),
      news: pickNews(data),
      cards: ways.length > 0 && { ways: ways.map((one) => routeCard({ way: one, data })) },
      nothing: ways.length === 0 && { why: words.noRoutes, next: null, actions: null },
      missing: ways.length > 0 && missing > 0 && words.missingRoutes(missing),
      status: ways.length > 0 && routesStatus(data),
      ...endingOf(),
    },
  });
}

/** Open a way over the cards, on the departure that its card shows. */
function openRoute({ way, taken }) {
  pages.push({
    kind: "route",
    way: way.way,
    taken,
    scroll: window.scrollY,
    opener: `route ${way.way}`,
  });
  startLive();
  redraw();
  showTop();
}

/** What a press of a departure's chip does: that departure shows, and is the one kept up to date. */
function showing({ state, taken }) {
  return () => {
    state.taken = taken;
    startLive();
    redraw();
  };
}

/** The departures of a way, to switch between. */
function departureChips({ way, data, shown, state }) {
  if (way.departures.length < 2) {
    return null;
  }
  return {
    $: { "aria-label": words.departures },
    departures: way.departures.map((departure) => {
      const time = departureTime({ departure, data });
      return {
        $: { "aria-pressed": String(departure === shown) },
        $text: departure.status === "cancelled" ? `${time} · ${words.cancelled}` : time,
        $click: showing({ state, taken: takenOf({ departure, data }) }),
      };
    }),
  };
}

/** When to set out, and what is left until then, or until the rider is there. */
function summaryOf({ departure, data }) {
  const until = untilOf({ departure, data });
  const trouble = troubleOf(departure);
  let when = null;
  if (departure.status === "cancelled") {
    when = { lead: words.cancelled, count: null };
  } else if (until.arrives <= 0) {
    when = { lead: words.tripState.finished[0], count: null };
  } else if (departure.under_way || until.leaves < 0) {
    when = { lead: words.thereIn, count: { minutes: until.arrives } };
  } else if (until.leaves === 0) {
    when = { lead: words.leaveNow, count: null };
  } else if (until.leaves <= 60) {
    when = { lead: words.leavesIn, count: { minutes: until.leaves } };
  }
  return {
    from: words.leaveFrom(data.from),
    times: routeTimes({ departure, data }),
    facts: [words.total(departure.minutes), ...routeFacts(departure)].join(" · "),
    warning: trouble && { text: words.changeShort[trouble.change.status] },
    when,
  };
}

/** A stop where the rider gets on or off; tapping it opens its board. */
function routeStop({ ride, isOn, data }) {
  const stop = isOn ? ride.from_stop : ride.to_stop;
  const planned = isOn ? ride.leaves : ride.arrives;
  const expected = isOn ? ride.expected_leaves : ride.expected_arrives;
  const isOff = ride.trust === "cancelled";
  const name = {
    about: null,
    name: stopName(stop),
    notes: isOn && ride.platform && `${words.platform} ${ride.platform}`,
  };
  const time = timeAtStop({
    stop: { planned, expected },
    run: { mode: ride.line.mode, kind: ageOfRide({ ride, data }) },
  });
  return {
    $class: `${stock(ride.line.mode)} ${isOn ? "gets-on" : "gets-off"}`,
    opens: canCallTools && { ...name, $click: () => void openStop(stop.stop_code) },
    plain: !canCallTools && name,
    time: !isOff && time,
    was: isOff && planned,
  };
}

/** One ride, between its two stops; tapping it opens the trip. */
function routeRide({ ride, data }) {
  const { line } = ride;
  const to = shortPlace(local({ hebrew: line.to, english: line.to_en })).split("/")[0];
  const isSeen = ride.trust === "live" || ride.trust === "estimated";
  const isOff = ride.trust === "cancelled";
  const says = isSeen
    ? `${lateWords(ride.delay_minutes ?? 0)}, ${seenWords(ride.data_age_seconds)}`
    : words.trust.planned;
  const about = {
    line: line.mode === "rail" ? words.trainTo(to) : words.rideTo({ line: line.line_number, to }),
    about: words.rideAbout({ stops: ride.stops, minutes: ride.ride_minutes }),
    runs: { $class: ageOfRide({ ride, data }), $text: isOff ? words.cancelled : says },
  };
  const trip = {
    args: {
      line_ref: line.line_ref,
      stop_code: ride.from_stop.stop_code,
      time: ride.leaves,
      date: ride.date ?? data.date,
    },
    line,
    stop: ride.from_stop,
    time: ride.leaves,
    cancelled: isOff,
  };
  const opens = opensTrip(trip);
  return {
    $class: stock(line.mode),
    ...wagonOf(line.mode),
    opens: opens && {
      ...about,
      $: { "data-opens": `${line.line_ref} ${ride.leaves}` },
      $click: () => void openTrip(trip),
    },
    plain: !opens && about,
  };
}

/** A departure's parts, top to bottom: each ride on a strip of its own, and the walks and changes between. */
function routeLine({ departure, data }) {
  const rows = departure.legs.flatMap((leg, index) => {
    if (leg.line) {
      const change = leg.change && [
        "walks",
        {
          foot: leg.change.walk_minutes > 0,
          says: words.change({ minutes: leg.change.minutes, walk: leg.change.walk_minutes }),
          warning: changeWarning(leg),
        },
      ];
      return [
        ...(change ? [change] : []),
        ["stops", routeStop({ ride: leg, isOn: true, data })],
        ["rides", routeRide({ ride: leg, data })],
        ["stops", routeStop({ ride: leg, isOn: false, data })],
      ];
    }
    // A walk between two rides is told with the change it is part of.
    const isInChange = departure.legs[index + 1]?.change;
    return isInChange ? [] : [["walks", { says: words.walking(leg.walk_minutes), warning: null }]];
  });
  return { $rows: rows };
}

/** One way, part by part: over the cards, or as the whole view when there is no other. */
function routePage({ way, data, state }) {
  const departure = shownOf({ way, data, taken: state.taken });
  return draw({
    id: "route",
    data: {
      back: backOf(),
      head: routesHead(data),
      summary: summaryOf({ departure, data }),
      chips: departureChips({ way, data, shown: departure, state }),
      line: routeLine({ departure, data }),
      reason: way.way === data.pick?.way && data.pick.reason && { why: data.pick.reason },
      notLoaded: stopFailed,
      status: routesStatus(data),
      ...endingOf(),
    },
  });
}

/**
 * What keeps the ways up to date: the same question again. The departure on an open way is asked for by
 * name, so it stays on screen after it left.
 */
function routesArgs(data) {
  if (!data.query || !areMoving(data)) {
    return undefined;
  }
  const opened = openedRoute(data);
  const way = opened && data.ways.find((one) => one.way === (opened.way ?? 1));
  if (!way?.departures.length) {
    return data.query;
  }
  opened.taken = takenOf({ departure: shownOf({ way, data, taken: opened.taken }), data });
  return { ...data.query, taken: { way: way.way, ...opened.taken } };
}

/** The arguments that redraw a live board from its data; undefined for anything else. */
function boardArgs(data) {
  if (!data || !Array.isArray(data.lines) || !data.stop?.stop_code) {
    return undefined;
  }
  return defined({
    stop_code: data.stop.stop_code,
    line: data.filter?.line,
    line_ref: data.filter?.line_ref,
    to_stop: data.filter?.to_stop,
    trips: data.trips,
    language: data.view_language,
  });
}

/** Call one of the server's tools: through the Apps SDK, else through the host (MCP Apps). */
async function callTool({ name, args }) {
  if (typeof window.openai?.callTool === "function") {
    return await window.openai.callTool(name, args);
  }
  return await request({ method: "tools/call", params: { name, arguments: args } });
}

/** Drop the arguments that are not set. */
function defined(args) {
  return Object.fromEntries(Object.entries(args).filter(([, value]) => value !== undefined));
}

/** The arguments that draw a board (live or planned) again from its data. */
function argsOf(data) {
  if (Array.isArray(data?.departures) && data.stop?.stop_code) {
    return defined({
      stop_code: data.stop.stop_code,
      planned: true,
      date: data.date,
      from_time: data.from,
      line: data.filter?.line,
      line_ref: data.filter?.line_ref,
      to_stop: data.filter?.to_stop,
      trips: data.trips,
      language: data.view_language,
    });
  }
  return boardArgs(data);
}

/** The public line numbers on a board, in the order they come. */
function linesOf(data) {
  const rows = Array.isArray(data?.departures) ? data.departures : (data?.lines ?? []);
  return [...new Set(rows.map((row) => String(row.line_number ?? "")).filter(Boolean))];
}

/** Keep the controls in step with a board just drawn; a new board from the model starts them over. */
function updateControls({ data, keep }) {
  controls.args = canCallTools ? argsOf(data) : undefined;
  controls.failed = false;
  const lines = linesOf(data);
  if (!keep) {
    controls.open = undefined;
    controls.day = undefined;
    controls.allLines = lines;
  } else if (!controls.args?.line && !controls.args?.line_ref) {
    controls.allLines = [...new Set([...controls.allLines, ...lines])];
  }
}

/** Draw the board for other arguments, from inside the view (no new chat message). Its choices close, unless `open`. */
async function showBoard({ args, open }) {
  if (controls.busy) {
    return;
  }
  controls.busy = true;
  app.setAttribute("aria-busy", "true");
  status.textContent = words.loading;
  try {
    const result = await callTool({ name: "refresh_stop_board", args: defined(args) });
    if (!result || result.isError || !argsOf(resultData(result))) {
      throw new Error("load failed");
    }
    controls.busy = false;
    controls.open = open;
    controls.day = undefined;
    render({ result, fromControls: true });
  } catch {
    controls.busy = false;
    controls.failed = true;
    redraw();
  } finally {
    app.removeAttribute("aria-busy");
    status.textContent = "";
  }
}

/** What a press of a board's control does: one at a time, and it shows loading until the board is drawn again. */
function pressing(act) {
  return async ({ currentTarget: button }) => {
    if (controls.busy) {
      return;
    }
    button.classList.add("loading");
    try {
      await act();
    } finally {
      // Nothing redrew the board: the button goes back as it was.
      button.classList.remove("loading");
    }
  };
}

/** "HH:MM" of minutes since midnight. */
function clockText(minutes) {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

/** The date (YYYY-MM-DD) some days after another. */
function dayAfter({ date, days }) {
  const day = new Date(`${date}T12:00:00Z`);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}

/** Fade an edge of the chip row only while a chip is hidden past it. */
function fadeChips(row) {
  const box = row.getBoundingClientRect();
  const first = row.firstElementChild.getBoundingClientRect();
  const last = row.lastElementChild.getBoundingClientRect();
  const rtl = root.dir === "rtl";
  const before = rtl ? first.right - box.right : box.left - first.left;
  const after = rtl ? box.left - last.left : last.right - box.right;
  row.classList.toggle("more-before", before > 1);
  row.classList.toggle("more-after", after > 1);
}

/** A new chip row: scrolled where it was, else to the picked line; edges faded. */
function showChips({ row, scrollLeft }) {
  if (scrollLeft !== undefined) {
    row.scrollLeft = scrollLeft;
  } else {
    const picked = row.querySelector('[aria-pressed="true"]');
    const box = row.getBoundingClientRect();
    const item = picked?.getBoundingClientRect();
    if (item && (item.left < box.left || item.right > box.right)) {
      row.scrollLeft +=
        root.dir === "rtl" ? item.right - box.right + 44 : item.left - box.left - 44;
    }
  }
  fadeChips(row);
  row.addEventListener("scroll", () => fadeChips(row), { passive: true });
  new ResizeObserver(() => fadeChips(row)).observe(row);
}

/** A chip that does this when it is pressed. `ask` is the button that opened it, where the focus goes when it closes. */
function chipOf({ ask, label, isPicked, act }) {
  return {
    $: { "aria-pressed": String(isPicked), "data-ask": ask },
    $text: label,
    $click: pressing(act),
  };
}

/** Whether a trip can still change: it is on its way, or leaves within the hour. */
function isMoving(data) {
  const now = nowOf(data);
  return (
    data.state === "running" ||
    (data.state === "not_started" &&
      data.date === now.date &&
      minutesOf(data.departs) - (now.minutes ?? 0) <= 60)
  );
}

/** Start keeping what is on top up to date: a live board or a trip (nothing for other results). */
function startLive() {
  clearTimeout(live.timer);
  const page = topPage();
  const data = resultData(lastResult);
  live.turn += 1;
  if (page?.kind === "trip") {
    live.tool = page.tool;
    live.args = page.data && !page.cancelled && isMoving(page.data) ? page.args : undefined;
  } else if (page?.kind === "line") {
    live.tool = page.tool;
    live.args = page.data ? page.args : undefined;
  } else if (isRoutes(data)) {
    live.tool = "refresh_routes";
    live.args = routesArgs(data);
  } else if (isLine(data)) {
    // The server adds vehicles, or says it could not, only to a map of today.
    const isToday = Boolean(data.vehicles || data.live_data_unavailable);
    live.tool = "refresh_line_map";
    live.args =
      isToday && data.line.line_ref
        ? defined({ line_ref: data.line.line_ref, language: data.view_language })
        : undefined;
  } else {
    live.tool = "refresh_stop_board";
    live.args = boardArgs(data);
  }
  live.since = Date.now();
  live.failures = 0;
  live.paused = false;
  scheduleRefresh();
}

/**
 * Plan the board's next update: 30 s, doubled after each failure up to 5
 * minutes. After 15 minutes, or an hour in full screen, it stops and says so,
 * with a button to go on.
 */
function scheduleRefresh() {
  clearTimeout(live.timer);
  if (!canCallTools || !live.args || live.paused) {
    return;
  }
  const until = display.mode === "fullscreen" ? FULL_LIVE_FOR_MS : LIVE_FOR_MS;
  if (Date.now() - live.since >= until) {
    live.paused = true;
    live.pausedAfterMs = until;
    redraw();
    return;
  }
  const wait = Math.min(REFRESH_MS * 2 ** live.failures, MAX_WAIT_MS);
  live.timer = setTimeout(() => void refresh(), wait);
}

/** Whether an answer is of the kind a refresh asked for. */
function answers({ data, tool }) {
  if (tool === "refresh_stop_board") {
    return Boolean(boardArgs(data));
  }
  return tool === "refresh_routes" ? isRoutes(data) : Array.isArray(data?.stops);
}

/** Ask the server for fresh times. A board out of sight waits until it is seen again. */
async function refresh() {
  if (document.hidden) {
    live.waiting = true;
    return;
  }
  live.waiting = false;
  const { turn, tool, args } = live;
  const page = topPage();
  try {
    const result = await callTool({ name: tool, args });
    if (turn !== live.turn) {
      return;
    }
    const data = resultData(result);
    const isPage = hasOwnData(page);
    if (!result || result.isError || !answers({ data, tool })) {
      throw new Error("refresh failed");
    }
    live.failures = 0;
    if (isPage) {
      keepPage({ page, data });
      if (page.kind === "trip" && !isMoving(data)) {
        live.args = undefined;
      }
    }
    render({ result: isPage ? lastResult : result, again: true });
    if (isRoutes(data)) {
      live.args = routesArgs(data);
    }
  } catch {
    if (turn !== live.turn) {
      return;
    }
    live.failures += 1;
    redraw();
  }
  scheduleRefresh();
}

document.addEventListener("visibilitychange", () => {
  if (!document.hidden && live.waiting) {
    void refresh();
  }
});

/** The body of the view for one tool result's data. */
function renderData(data) {
  if (Array.isArray(data.departures)) {
    return plannedBoard(data);
  }
  if (Array.isArray(data.lines) && data.stop) {
    return display.mode === "fullscreen" ? signBoard(data) : liveBoard(data);
  }
  if (isRoutes(data)) {
    return routesView(data);
  }
  if (data.line && Array.isArray(data.stops)) {
    return lineView({ data, state: lineState });
  }
  return draw({ id: "message", data: { text: words.noData } });
}

/** Web Mercator pixel position of a [lon, lat] on a world of one tile, 256 px wide. */
function mercator([lon, lat]) {
  const sin = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180);
  return [
    ((lon + 180) / 360) * TILE_SIZE,
    (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * TILE_SIZE,
  ];
}

/**
 * Where a map's places go in a picture of this width: as tall as the line
 * needs, and at the closest zoom that fits it (any zoom, not only the tiles' whole ones).
 */
function mapFrame({ box: [west, south, east, north], width }) {
  const pad = 40;
  const [left, bottom] = mercator([west, south]);
  const [right, top] = mercator([east, north]);
  const spanX = Math.max(right - left, 1e-9);
  const spanY = Math.max(bottom - top, 1e-9);
  const height = Math.round(
    Math.min(420, Math.max(240, ((width - pad * 2) * spanY) / spanX + pad * 2)),
  );
  const scale = Math.min((width - pad * 2) / spanX, (height - pad * 2) / spanY, 2 ** 16);
  const originX = ((left + right) / 2) * scale - width / 2;
  const originY = ((top + bottom) / 2) * scale - height / 2;
  return {
    width,
    height,
    scale,
    originX,
    originY,
    place: (position) => {
      const [worldX, worldY] = mercator(position);
      return [worldX * scale - originX, worldY * scale - originY];
    },
  };
}

/** The map's OpenStreetMap tiles; `onFail` when the host blocks them or the reader is offline. */
function mapTiles({ frame: { width, height, scale, originX, originY }, onFail }) {
  const zoom = Math.min(16, Math.max(0, Math.round(Math.log2(scale))));
  const size = (TILE_SIZE * scale) / 2 ** zoom;
  const lastTile = 2 ** zoom - 1;
  const images = [];
  for (let tileX = Math.floor(originX / size); tileX * size < originX + width; tileX++) {
    for (let tileY = Math.floor(originY / size); tileY * size < originY + height; tileY++) {
      if (tileX < 0 || tileY < 0 || tileX > lastTile || tileY > lastTile) {
        continue;
      }
      const image = shape({
        tag: "image",
        href: `${TILE_URL}/${zoom}/${tileX}/${tileY}.png`,
        x: tileX * size - originX,
        y: tileY * size - originY,
        // A hair over, so no seam shows between tiles that are not at their own size.
        width: size + 0.5,
        height: size + 0.5,
      });
      image.addEventListener("error", onFail);
      images.push(image);
    }
  }
  return images;
}

/** An SVG element with its attributes. */
function shape({ tag, ...attributes }) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(attributes)) {
    node.setAttribute(key, String(value));
  }
  return node;
}

/** Where a vehicle is drawn: where it reported, but on the line when it is on its way between two stops. */
function vehicleSpot({ index, reported, spots }) {
  const from = spots[index];
  const to = spots[index + 1];
  if (!from || !to) {
    return from ?? reported;
  }
  const [spanX, spanY] = [to[0] - from[0], to[1] - from[1]];
  const length = spanX ** 2 + spanY ** 2 || 1;
  const along = Math.min(
    1,
    Math.max(0, ((reported[0] - from[0]) * spanX + (reported[1] - from[1]) * spanY) / length),
  );
  return [from[0] + spanX * along, from[1] + spanY * along];
}

/** How wide the map is drawn: as wide as the view, between a narrow phone and a wide chat. */
function mapWidth() {
  return Math.round(Math.min(680, Math.max(260, app.clientWidth - 4)));
}

/** What is around the drawing of a map: its size, what was tapped on it, and its links. */
function mapOf({ data, vehicles, frame, picked }) {
  const card = pickedOf({ data, vehicles, picked });
  return {
    drawing: {
      $: {
        viewBox: `0 0 ${frame.width} ${frame.height}`,
        "aria-label": words.map(data.stops.length),
      },
    },
    picked: card,
    hint: !card && canCallTools,
    place: { $: { href: mapLink({ box: data.map.bbox, scale: frame.scale }) } },
  };
}

/** A line over OpenStreetMap tiles: its stops, its vehicles, and what the reader tapped. */
function drawMap({ map, data, vehicles, frame, state }) {
  const svg = map.querySelector('[data-part="drawing"]');
  const { width } = frame;
  const tiles = shape({ tag: "g" });
  tiles.append(
    ...mapTiles({
      frame,
      // Blocked by the host or offline: keep the plain map, drop the credit.
      onFail: () => {
        tiles.replaceChildren();
        map.querySelector('[data-part="credit"]').hidden = true;
      },
    }),
  );
  svg.append(tiles);
  const style = getComputedStyle(root);
  const color = (name) => style.getPropertyValue(name).trim();
  const spots = data.stops.map((stop) => frame.place([stop.lon, stop.lat]));
  const points = spots.map((spot) => spot.join(",")).join(" ");
  const path = {
    points,
    fill: "none",
    "stroke-linejoin": "round",
    "stroke-linecap": "round",
  };
  // The same drawing as in the list under the map, from the blank page.
  const vehiclePath = document
    .getElementById("line")
    .content.querySelector(`[data-icon="${vehicleIcon(data.line.mode)}"] path`)
    .getAttribute("d");
  // The line in its stock, edged in ink, like the strips on the website.
  const stockColor = color(`--stock-${stock(data.line.mode).replace("_", "-")}`);
  svg.append(
    shape({ tag: "polyline", ...path, stroke: "var(--ink)", "stroke-width": 9 }),
    shape({ tag: "polyline", ...path, stroke: stockColor, "stroke-width": 6 }),
  );
  spots.forEach(([cx, cy], index) => {
    const picked = index === state.picked?.stop;
    const strong = picked || index === 0 || index === spots.length - 1;
    svg.append(
      shape({
        tag: "circle",
        cx,
        cy,
        r: picked ? 8 : strong ? 6 : 3.25,
        fill: strong ? "var(--ink)" : "var(--paper)",
        stroke: strong ? "var(--paper)" : "var(--ink)",
        "stroke-width": picked ? 3 : 1.75,
      }),
    );
  });
  const vehicleSpots = vehicles.map(({ index, lon, lat }) =>
    vehicleSpot({ index, reported: frame.place([lon, lat]), spots }),
  );
  vehicles.forEach((vehicle, index) => {
    const [centerX, centerY] = vehicleSpots[index];
    const picked = state.picked?.trip === vehicle.trip;
    const size = picked ? 34 : 28;
    svg.append(
      shape({
        tag: "rect",
        x: centerX - size / 2,
        y: centerY - size / 2,
        width: size,
        height: size,
        rx: 3,
        fill: "var(--ink)",
        stroke: "var(--paper)",
        "stroke-width": picked ? 3 : 2,
      }),
      shape({
        tag: "path",
        d: vehiclePath,
        fill: "var(--paper)",
        transform: `translate(${centerX - 9} ${centerY - 9}) scale(0.75)`,
      }),
    );
  });
  // Stops stand closer together than a finger is wide: a tap takes the nearest vehicle, else the nearest stop.
  svg.addEventListener("click", (event) => {
    const box = svg.getBoundingClientRect();
    const tapX = ((event.clientX - box.left) * width) / box.width;
    const tapY = ((event.clientY - box.top) * frame.height) / box.height;
    const nearest = (places) => {
      const away = places.map(([placeX, placeY]) => Math.hypot(placeX - tapX, placeY - tapY));
      const least = Math.min(...away);
      return least <= TAP_REACH ? away.indexOf(least) : -1;
    };
    const vehicle = nearest(vehicleSpots);
    const stop = nearest(spots);
    state.picked =
      vehicle >= 0 ? { trip: vehicles[vehicle].trip } : stop >= 0 ? { stop } : undefined;
    redraw();
  });
}

/** The address of the same place on OpenStreetMap's own site. */
function mapLink({ box: [west, south, east, north], scale }) {
  const lat = ((south + north) / 2).toFixed(5);
  const lon = ((west + east) / 2).toFixed(5);
  return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=${Math.floor(Math.log2(scale))}/${lat}/${lon}`;
}

/** What was tapped on the map, with the one thing to do about it. */
function pickedOf({ data, vehicles, picked }) {
  const vehicle = vehicles.find((candidate) => candidate.trip === picked?.trip);
  if (vehicle) {
    return {
      name: words.near(stopName(data.stops[vehicle.index])),
      says: { $class: vehicle.kind, $text: vehicle.says },
      action: canOpen(vehicle) && {
        $text: words.openTrip,
        $click: () => openVehicle({ vehicle, line: data.line }),
      },
    };
  }
  const stop = data.stops[picked?.stop];
  if (!stop) {
    return null;
  }
  return {
    name: stopName(stop),
    says: words.fromStart(stop.minutes_from_start ?? 0),
    action: canCallTools &&
      picked.stop < data.stops.length - 1 && {
        $text: words.openStop,
        $click: () => void openStop(stop.stop_code),
      },
  };
}

/**
 * Open a link through the host (ui/open-link), which sandboxed views need;
 * when there is no host or it refuses, open it in a new tab.
 */
async function openLink(url) {
  try {
    if (window.parent === window) {
      throw new Error("no host");
    }
    const result = await request({ method: "ui/open-link", params: { url } });
    if (result && result.isError) {
      throw new Error("host refused");
    }
  } catch {
    window.open(url, "_blank", "noopener");
  }
}

document.addEventListener("click", (event) => {
  const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
  if (link) {
    event.preventDefault();
    void openLink(link.href);
  }
});

/** The data of a tool result: its structuredContent, else its JSON text. */
function resultData(result) {
  if (result && typeof result.structuredContent === "object" && result.structuredContent) {
    return result.structuredContent;
  }
  const text = (result?.content ?? []).find((block) => block.type === "text")?.text;
  try {
    return text ? JSON.parse(text) : undefined;
  } catch {
    return { error: text };
  }
}

/** A stop as the model reads it: its name in English, with its code to ask about. */
function stopForModel(place) {
  return `${place.name_en ?? place.name} (stop ${place.stop_code})`;
}

/** The trip on screen, in words the model reads (English, whatever the view's language). */
function tripSummary(data) {
  const line = data.line ?? {};
  const next = data.next_stop;
  const place = data.last_seen?.at_stop ?? data.last_seen?.after_stop;
  const seen =
    data.trust === "estimated" && place
      ? ` It was last seen near ${stopForModel(place)}, ${data.delay_minutes ?? 0} minutes behind its timetable.`
      : " Its times are from the timetable, with no recent position.";
  const ahead = next
    ? ` Next stop: ${stopForModel(next)} at ${next.expected ?? next.planned}.`
    : " It has made its last stop.";
  const text = `The user opened one trip in the view: line ${line.line_number} to ${line.to_en ?? line.to}, line_ref ${line.line_ref}, which leaves its first stop at ${data.departs} on ${data.date} (${data.state}).${seen}${ahead} This is what the user is looking at now, in place of the stop board. For its stops, call get_trip with the same line_ref, time and date.`;
  return {
    text,
    board: defined({
      trip: line.line_ref,
      time: data.departs,
      date: data.date,
      state: data.state,
      trust: data.trust,
      delay_minutes: data.delay_minutes,
    }),
  };
}

/** The line on the map, in words the model reads (English, whatever the view's language). */
function lineSummary(data) {
  const { line } = data;
  const vehicles = vehiclesOf(data).map((vehicle) => {
    const stop = data.stops[vehicle.index];
    return `the ${vehicle.trip_scheduled_start ?? "?"} run near ${stop?.name_en ?? stop?.name}, ${vehicle.delay_minutes ?? "?"} min late, seen ${vehicle.age_minutes} min ago`;
  });
  return {
    text: `The view now shows a map of line ${line.line_number} to ${line.to_en ?? line.to}, line_ref ${line.line_ref}, with its ${data.stops.length} stops and ${vehicles.length} vehicles${vehicles.length ? `: ${vehicles.slice(0, 10).join("; ")}` : ""}. This is what the user is looking at, which may differ from the tool result you got.`,
    board: defined({
      line_map: line.line_ref,
      vehicles: data.vehicles?.length,
      live_data_unavailable: data.live_data_unavailable,
    }),
  };
}

/** One departure of a way, in words the model reads. */
function departureForModel({ departure, data }) {
  const state = {
    ok: "every change works",
    tight: "a tight change",
    missed: "a change is missed, so these times use the next ride",
    cancelled: "cancelled",
  }[departure.status];
  const date = departure.date ?? data.date;
  return `leaves ${departure.leaves}${date === nowOf(data).date ? "" : ` on ${date}`}, arrives ${departure.arrives}, ${state}`;
}

/** The ways on screen, in words the model reads (English, whatever the view's language). */
function routesSummary(data) {
  const opened = openedRoute(data);
  const way = opened && data.ways.find((one) => one.way === (opened.way ?? 1));
  const shown = way?.departures.length && shownOf({ way, data, taken: opened.taken });
  const ways = data.ways.map((one) =>
    one.departures.length
      ? `way ${one.way}${one.way === data.pick?.way ? " (your pick)" : ""} ${departureForModel({ departure: nextOf(one), data })}`
      : `way ${one.way} has no departures`,
  );
  const what = shown
    ? `The user opened way ${way.way} of the routes you planned from ${data.from} to ${data.to}: it ${departureForModel({ departure: shown, data })}.`
    : `The view now shows the routes you planned from ${data.from} to ${data.to}.`;
  return {
    text: `${what} Next departures: ${ways.join("; ")}. This is what the user is looking at, which may differ from the tool result you got. For fresh details, call get_route_times with the same ways.`,
    board: defined({
      routes: data.ways.length,
      way: shown ? way.way : undefined,
      leaves: shown ? shown.leaves : undefined,
      arrives: shown ? shown.arrives : undefined,
      status: shown ? shown.status : undefined,
      live_data_unavailable: data.live_data_unavailable,
    }),
  };
}

/** What is on screen, in words the model reads: routes, a trip, a line's map, or a stop's board. */
function screenSummary(data) {
  if (isRoutes(data)) {
    return routesSummary(data);
  }
  if (isLine(data)) {
    return lineSummary(data);
  }
  return Array.isArray(data?.stops) && data.departs ? tripSummary(data) : boardSummary(data);
}

/** A stop board's place, filters and rows, in words the model reads (English, whatever the view's language). */
function boardSummary(data) {
  if (!data?.stop?.stop_code || !(Array.isArray(data.departures) || Array.isArray(data.lines))) {
    return undefined;
  }
  const planned = Array.isArray(data.departures);
  const rows = planned
    ? data.departures.map(
        (trip) =>
          `${trip.line_number} to ${trip.to_en ?? trip.to} at ${trip.time}${trip.next_day ? " (next day)" : ""}`,
      )
    : [
        ...(data.lines ?? [])
          .filter((group) => group.arrivals?.length)
          .map((group) => {
            const next = group.arrivals[0];
            const when = next.minutes <= 0 ? "now" : `in ${next.minutes} min`;
            return `${group.line_number} to ${group.destination_en ?? group.destination} ${when} (${next.eta}, ${next.trust ?? "live"})`;
          }),
        ...(data.upcoming ?? []).map(
          (trip) => `${trip.line_number} to ${trip.to_en ?? trip.to} at ${trip.time} (planned)`,
        ),
      ];
  let shows;
  if (planned) {
    shows = data.trips
      ? `the next ${data.trips} planned trips from ${data.from} on ${data.date}`
      : `the planned timetable for ${data.date}, ${data.from}–${data.to}`;
  } else {
    shows = data.trips
      ? `the next ${data.trips} trips, live where a vehicle reports`
      : `live arrivals for the next ${data.window_minutes ?? 60} minutes`;
  }
  const filters = [
    data.filter?.line ? `line ${data.filter.line}` : "",
    data.to_stop ? `to ${stopForModel(data.to_stop)}` : "",
  ].filter(Boolean);
  let state = "";
  if (!planned && data.live_data_unavailable) {
    state = " Live data is unavailable, so its times are from the timetable.";
  } else if (!planned && data.planned_fallback) {
    state = ` Live data is ${data.live_data_behind_minutes ?? "some"} minutes behind, so its times are from the timetable.`;
  }
  const next = data.next_departure;
  const listed = rows.length
    ? ` Rows: ${rows.slice(0, 10).join("; ")}${rows.length > 10 ? `; and ${rows.length - 10} more` : ""}.`
    : ` It shows no trips${next?.time ? `; the next one leaves at ${next.time} on ${next.date}` : ""}.`;
  const text = `The stop board the user sees now shows ${shows} at ${stopForModel(data.stop)}${filters.length ? `, ${filters.join(", ")}` : ""}.${state}${listed} This is what the user is looking at, which may differ from the tool result you got.`;
  const board = defined({
    stop_code: data.stop.stop_code,
    board: planned ? "planned" : "live",
    date: planned ? data.date : String(data.now ?? "").slice(0, 10),
    from: planned ? data.from : clockOf(data.now),
    to: planned ? data.to : undefined,
    line: data.filter?.line,
    to_stop: data.to_stop?.stop_code,
    trips: data.trips,
    live_data_unavailable: data.live_data_unavailable,
    live_data_behind_minutes: data.live_data_behind_minutes,
    rows: rows.slice(0, 10),
  });
  return { text, board };
}

/** Wait for something the host may refuse, when the view goes on the same without it. */
async function unlessRefused(answer) {
  try {
    await answer;
  } catch {
    // The model then answers from the result it already has.
  }
}

/**
 * Tell the host what the board shows now, after the reader or a refresh
 * changed it, so the model answers about the board on screen (MCP Apps
 * ui/update-model-context; the Apps SDK's widget state).
 */
function tellModel({ data, changed }) {
  const summary = screenSummary(data);
  if (!summary || summary.text === toldModel) {
    return;
  }
  toldModel = summary.text;
  if (!changed) {
    return;
  }
  if (hostCapabilities.updateModelContext) {
    void unlessRefused(
      request({
        method: "ui/update-model-context",
        params: {
          content: [{ type: "text", text: summary.text }],
          structuredContent: summary.board,
        },
      }),
    );
  }
  if (typeof window.openai?.setWidgetState === "function") {
    void unlessRefused(window.openai.setWidgetState({ board: summary.board }));
  }
}

/**
 * Show a tool result. A new result from the model starts the live
 * updates again; `again` redraws (an update, a new language or theme).
 */
function render({ result, again = false, fromControls = false }) {
  if (result !== lastResult) {
    receivedAt = Date.now();
  }
  lastResult = result;
  const data = resultData(result);
  const focused = document.activeElement?.closest?.("button");
  const onTitle = document.activeElement?.matches?.("#app h1");
  // A loading button's own label and class, not "Loading…".
  const focusedLabel = focused?.dataset.label ?? focused?.textContent;
  const focusedClass = focused?.className.replace(/\s*\bloading\b/, "");
  if (!again) {
    // A new result from the model closes the pages opened over the last one.
    if (!fromControls) {
      pages.length = 0;
      lineState = { picked: undefined, open: new Set() };
      routeState = { taken: undefined };
    }
    updateControls({ data, keep: fromControls });
    startLive();
  }
  const page = topPage();
  // A redraw (every 30 s on a live board) keeps the chips where the reader scrolled them.
  const chipsScroll = [...app.querySelectorAll(".chips")].map((row) => row.scrollLeft);
  app.replaceChildren();
  // The model passes the user's language; it wins over the app's setting.
  if (data?.view_language) {
    setLanguage(data.view_language);
  }
  if (hasOwnData(page)) {
    app.append(page.kind === "trip" ? tripPage(page) : linePage(page));
    tellModel({ data: page.data, changed: true });
  } else if (result?.isError || !data || data.error) {
    const text =
      (result?.content ?? []).map((block) => block.text ?? "").join("\n") ||
      data?.error ||
      words.noData;
    showMessage(text);
  } else {
    app.append(renderData(data));
    // A redraw from the model's own result tells it nothing new.
    tellModel({ data, changed: again || fromControls });
    document.title = app.querySelector("h1")?.textContent || document.title;
    for (const [index, row] of [...app.querySelectorAll(".chips")].entries()) {
      showChips({ row, scrollLeft: fromControls ? undefined : chipsScroll[index] });
    }
  }
  fitSign();
  // A page's title keeps the focus it got when the page opened, while its stops come in.
  if (onTitle) {
    focusTitle();
  }
  // An update must not take the keyboard away from the button the reader was on.
  if (focused) {
    const same = [...app.querySelectorAll("button")].find(
      (button) => button.className === focusedClass && button.textContent === focusedLabel,
    );
    const similar = focusedClass
      ? app.querySelector(`button.${focusedClass.trim().split(/\s+/).join(".")}`)
      : null;
    // A chip whose row closed gives it back to the button that opened it.
    const opener = focused.dataset.ask && app.querySelector(`[data-ask="${focused.dataset.ask}"]`);
    (same ?? (opener || similar))?.focus();
  }
  reportSize();
}

/** Draw what shows again: something about it changed, and not the model's result. */
function redraw() {
  render({ result: lastResult, again: true });
}

/** Apply the host's theme, language and font. */
function applyContext(context) {
  if (!context) {
    return;
  }
  if (context.theme) {
    hostTheme = context.theme;
    setTheme();
  }
  // Only the host's font, as a fallback: the colours are the website's, and keep their meaning.
  const font = context.styles?.variables?.["--font-sans"];
  if (font) {
    root.style.setProperty("--font-sans", font);
  }
  if (context.locale) {
    setLanguage(context.locale);
  }
  if (Array.isArray(context.availableDisplayModes)) {
    display.modes = context.availableDisplayModes;
  }
  for (const [side, size] of Object.entries(context.safeAreaInsets ?? {})) {
    root.style.setProperty(`--inset-${side}`, `${Number(size) || 0}px`);
  }
  setMode(context.displayMode);
  if (lastResult) {
    redraw();
  }
}

/**
 * Tell the host the content size, so it can size the frame (only when it
 * changed). Measured on the body: the page's own scroll size never drops
 * below the frame, so after "Show fewer" it would keep the taller size.
 */
function reportSize() {
  requestAnimationFrame(() => {
    const box = document.body.getBoundingClientRect();
    const width = Math.ceil(box.width);
    const height = Math.ceil(box.height);
    const size = `${width}x${height}`;
    if (size !== lastSize) {
      lastSize = size;
      post({ method: "ui/notifications/size-changed", params: { width, height } });
    }
  });
}

window.addEventListener("message", (event) => {
  // Only the host that embeds the view may drive it: ignore messages
  // from any other window (another frame, a popup, the view itself).
  if (event.source !== window.parent || window.parent === window) {
    return;
  }
  const message = event.data;
  if (!message || message.jsonrpc !== "2.0") {
    return;
  }
  if (message.id !== undefined && !message.method && pending.has(message.id)) {
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) {
      reject(new Error(message.error.message ?? "request failed"));
    } else {
      resolve(message.result);
    }
    return;
  }
  if (message.method === "ui/notifications/tool-result") {
    render({ result: message.params });
  } else if (message.method === "ui/notifications/host-context-changed") {
    applyContext(message.params);
    reportSize();
  } else if (message.method === "ui/notifications/tool-cancelled") {
    showMessage(words.cancelledView);
  } else if (
    message.id !== undefined &&
    (message.method === "ui/resource-teardown" || message.method === "ping")
  ) {
    if (message.method === "ui/resource-teardown") {
      clearTimeout(live.timer);
      live.args = undefined;
    }
    post({ id: message.id, result: {} });
  }
});

// The map is drawn for the width it has.
let drawnWidth = 0;
new ResizeObserver(() => {
  if (app.clientWidth !== drawnWidth) {
    drawnWidth = app.clientWidth;
    if (app.querySelector(".map")) {
      redraw();
    }
  }
}).observe(app);
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", setTheme);
new ResizeObserver(reportSize).observe(document.body);
// Apps SDK hosts that predate MCP Apps put the result, theme and locale on window.openai.
setLanguage(window.openai?.locale ?? navigator.language);
hostTheme = window.openai?.theme;
setTheme();

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && display.mode === "fullscreen") {
    void requestMode("inline");
  }
});
window.addEventListener("resize", () => {
  if (app.querySelector(".sign")) {
    redraw();
  }
});
setInterval(() => {
  const clock = app.querySelector(".sign .clock");
  if (clock) {
    clock.textContent = clockNow(resultData(lastResult));
  }
}, CLOCK_MS);

/** Say hello to the host (MCP Apps), and learn what it offers and how it looks. */
async function meetHost() {
  try {
    const result = await request({
      method: "ui/initialize",
      params: {
        appInfo: { name: "israel-transit-view", version: "1.0.0" },
        appCapabilities: { availableDisplayModes: ["inline", "fullscreen"] },
        protocolVersion: "2026-01-26",
      },
    });
    hostCapabilities = result?.hostCapabilities ?? {};
    canCallTools = Boolean(hostCapabilities.serverTools);
    applyContext(result?.hostContext);
    post({ method: "ui/notifications/initialized", params: {} });
  } catch {
    showMessage(words.needsHost);
  }
}

if (window.openai && window.openai.toolOutput) {
  canCallTools = typeof window.openai.callTool === "function";
  display.modes = window.openai.requestDisplayMode ? ["inline", "fullscreen"] : [];
  // The host says so when the reader opens or closes the full screen with its own buttons.
  window.addEventListener("openai:set_globals", (event) =>
    setMode(event.detail?.globals?.displayMode),
  );
  setMode(window.openai.displayMode);
  render({ result: { structuredContent: window.openai.toolOutput } });
} else if (window.parent !== window) {
  void meetHost();
} else {
  showMessage(words.needsHost);
}
