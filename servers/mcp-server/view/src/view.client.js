import "@transit/brand/client/elements.client.js";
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
/** The board on screen: the arguments that drew it, every line seen at the stop, and a failed change. */
const controls = { args: undefined, allLines: [], failed: false, busy: false };
/**
 * Pages the reader opened over the model's own result, the last one on top: a trip
 * (`kind: "trip"`), a line on the map (`kind: "line"`), or the board of another stop (`kind: "board"`, drawn from
 * `lastResult`, which keeps the board under it to go back to).
 */
const pages = [];
/** What the reader picked and unfolded on the line map that is the model's own result. */
let lineState = { picked: undefined, open: new Set() };
/** Lists the reader opened with "Show all", kept open when the board updates. */
const expandedLists = new Set();

let lang = "he";
let words = WORDS.he;

/** Send a JSON-RPC message to the host. */
function post(message) {
  window.parent.postMessage({ jsonrpc: "2.0", ...message }, "*");
}

/** Send a request to the host and wait for its result. */
function request(method, params) {
  const id = nextId++;
  post({ id, method, params });
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
}

/** An element with optional class and text; text is never parsed as HTML. */
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) {
    node.className = className;
  }
  if (text !== undefined && text !== null) {
    node.textContent = String(text);
  }
  return node;
}

/** Text only screen readers read. */
function sr(text) {
  return el("span", "sr", text);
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
function local(hebrew, english) {
  return lang === "en" && english ? english : (hebrew ?? "");
}

/** "דן (Dan)" → "דן" in Hebrew, "Dan" in English. */
function operatorName(operator) {
  const match = /^(.*?)\s*\((.+)\)$/.exec(operator ?? "");
  return match ? local(match[1], match[2]) : (operator ?? "");
}

/** The ticket stock of a mode. */
function stock(mode) {
  if (mode === "rail") {
    return "rail";
  }
  return mode === "light_rail" || mode === "subway" ? "light_rail" : "bus";
}

/** Text kept left to right inside a right-to-left line (times, ranges, English names). */
function ltr(text) {
  return text ? `\u2066${text}\u2069` : "";
}

/** A stop's display name in the view's language. */
function stopName(stop) {
  return stop ? local(stop.name, stop.name_en) : "";
}

/** Minutes since midnight of "HH:MM". */
function minutesOf(clock) {
  const match = /^(\d{1,2}):(\d{2})/.exec(clock ?? "");
  return match ? Number(match[1]) * 60 + Number(match[2]) : undefined;
}

/** Minutes from `from` to `to` ("HH:MM"), across midnight. */
function minutesBetween(from, to) {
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

/** A date's weekday, short ("Sat", "יום ש׳"), for a step to another day. */
function dayName(date) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date ?? "");
  if (!match) {
    return "";
  }
  const day = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12));
  return new Intl.DateTimeFormat(lang, { weekday: "short", timeZone: "UTC" }).format(day);
}

/** The header: the title, and a line under it. */
function header(title, sub) {
  const head = el("div", "head");
  const heading = el("h1", /\d/.test(title) ? "" : "display", title);
  heading.dir = "auto";
  head.append(heading);
  if (sub) {
    head.append(el("p", "", sub));
  }
  return head;
}

/** The line-number stub, with its mode and "line" for screen readers. */
function stub(item) {
  const number = String(item.line_number ?? "");
  const cell = el("td", `stub${number.length > 3 ? " long" : ""}`);
  const mode = words.modes[item.mode] ?? words.modes.bus;
  cell.append(sr(`${mode}, ${words.line} `), number);
  return cell;
}

/**
 * Show only the first `limit` items (`selector`) of a long list, with a
 * "Show all (N)" button that expands and collapses it.
 */
function collapsible(node, selector, limit) {
  const items = [...node.querySelectorAll(selector)];
  // Hiding one or two rows behind a button saves nothing.
  if (items.length <= limit + 2) {
    return node;
  }
  const wrapper = el("div");
  const toggle = el("button", "button outlined more");
  toggle.type = "button";
  let expanded = expandedLists.has(selector);
  const update = () => {
    items.forEach((item, index) => {
      item.hidden = !expanded && index >= limit;
    });
    toggle.textContent = expanded ? words.showFewer : words.showAll(items.length);
    toggle.setAttribute("aria-expanded", String(expanded));
    reportSize();
  };
  toggle.addEventListener("click", () => {
    expanded = !expanded;
    if (expanded) {
      expandedLists.add(selector);
    } else {
      expandedLists.delete(selector);
    }
    update();
  });
  wrapper.append(node, toggle);
  update();
  return wrapper;
}

/** A table with the board's column headers and, for live data, the hour scale. */
function board(caption, headers, withScale) {
  const table = el("table");
  table.createCaption().append(sr(caption));
  const head = table.createTHead();
  const row = head.insertRow();
  for (const text of headers) {
    const cell = el("th", "", text);
    cell.scope = "col";
    row.append(cell);
  }
  if (withScale) {
    const scaleRow = head.insertRow();
    scaleRow.setAttribute("aria-hidden", "true");
    scaleRow.append(el("td"));
    const cell = el("td", "scale-cell");
    cell.colSpan = 2;
    const scale = el("transit-scale");
    scale.setAttribute("now", words.scaleNow);
    scale.setAttribute("hour", words.scaleHour);
    cell.append(scale);
    scaleRow.append(cell);
  }
  return table;
}

/**
 * How fresh a live arrival's data is: live, aging, old, or planned (no
 * vehicle seen), from the server's trust and data age; older results
 * without them are read from the vehicle and the times.
 */
function freshness(arrival, data) {
  const estimated = arrival.trust === "estimated";
  if (arrival.trust === "planned" || (!arrival.trust && !arrival.vehicle && !arrival.recorded_at)) {
    return { kind: "planned", estimated };
  }
  let minutes;
  if (typeof arrival.data_age_seconds === "number") {
    minutes = Math.floor(arrival.data_age_seconds / 60);
  } else {
    const seen = arrival.recorded_at ?? clockOf(data.source_timestamp);
    const age = minutesBetween(seen, clockOf(data.now)) ?? 0;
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

/** A line's strip: its planned times and real vehicles in the coming hour. */
function strip(group, data) {
  const node = el("transit-strip");
  const now = clockOf(data.now);
  const planned = group.arrivals.map((arrival) => minutesBetween(now, arrival.planned));
  const seen = group.arrivals.filter((arrival) => !arrival.cancelled && arrival.vehicle);
  const soon = (minute) => minute !== undefined && minute <= 60;
  node.setAttribute("planned", planned.filter(soon).join(" "));
  node.setAttribute(
    "live",
    seen
      .map((arrival) => Math.max(0, arrival.minutes))
      .filter(soon)
      .join(" "),
  );
  return node;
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

/** The time cell of a line's next arrival: minutes, clock, and how fresh it is. */
function arrivalTime(arrival, group, age) {
  const time = el("td", `time ${arrival.cancelled ? "" : age.kind}`);
  if (arrival.cancelled) {
    time.append(el("b", "", arrival.eta), el("span", "state", words.cancelled));
    return time;
  }
  if (arrival.minutes <= 0) {
    time.append(el("b", "", words.now));
  } else {
    const unit = el("span", "", ` ${words.inMinutes}`);
    unit.setAttribute("aria-hidden", "true");
    time.append(el("b", "", arrival.minutes), unit, sr(` ${words.minutes}.`));
  }
  const clock = el("span", "clock");
  const moved = arrival.planned && arrival.planned !== arrival.eta;
  // A train shows its planned time whenever it moved; a bus only when over 2 minutes off.
  if (moved && (group.mode === "rail" || Math.abs(arrival.delay_minutes ?? 0) > 2)) {
    clock.append(
      sr(`${words.scheduledFor} `),
      el("s", "", arrival.planned),
      " ",
      sr(`${words.expectedAt} `),
    );
  }
  clock.append(el("time", "", arrival.eta));
  time.append(clock);
  // The colour says how sure the time is; the words are for screen readers and on hover.
  const sure = trustWords(age);
  time.title = sure;
  time.append(sr(` ${sure}.`));
  return time;
}

/** One line on the live board: its next arrival, the ones after it, and the strip. */
function liveRow(group, data) {
  const [first, ...rest] = group.arrivals;
  const age = freshness(first, data);
  const body = el("tbody", `${stock(group.mode)} with-strip${first.cancelled ? " cancelled" : ""}`);
  const row = body.insertRow();
  const lineStub = stub(group);
  lineStub.rowSpan = 2;
  row.append(lineStub);
  const to = el("td", "to");
  const destination = el("strong", "", local(group.destination, group.destination_en));
  destination.dir = "auto";
  to.append(destination, el("span", "", operatorName(group.operator)));
  if (first.arrives_at_to_stop) {
    to.append(el("span", "", words.there(first.arrives_at_to_stop)));
  }
  if (rest.length) {
    const then = el("span");
    then.append(`${words.then}: `);
    rest.forEach((arrival, index) => {
      then.append(index > 0 ? ", " : "");
      if (arrival.cancelled) {
        then.append(el("s", "", arrival.eta), sr(` ${words.cancelled}`));
      } else {
        then.append(arrival.eta);
      }
    });
    to.append(then);
  }
  row.append(to, arrivalTime(first, group, age));
  const stripRow = body.insertRow();
  stripRow.setAttribute("aria-hidden", "true");
  const cell = el("td");
  cell.colSpan = 2;
  cell.append(strip(group, data));
  stripRow.append(cell);
  opensTrip(body, arrivalTrip({ group, arrival: first, data }));
  return body;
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

/** Make a board's row open its trip: the whole row for a finger, its destination for a keyboard. */
function opensTrip(row, trip) {
  if (!canCallTools || !trip.args.line_ref || !trip.args.time) {
    return;
  }
  row.classList.add("tap");
  const button = el("button", "open-trip");
  button.type = "button";
  button.dataset.opens = `${trip.args.line_ref} ${trip.args.time}`;
  const name = row.querySelector(".to strong");
  button.append(...name.childNodes, sr(`. ${words.followTrip}`));
  name.append(button);
  const side = icon("forward");
  side.classList.add("side");
  row.querySelector(".time").append(side);
  row.addEventListener("click", () => {
    if (!controls.busy) {
      void openTrip(trip);
    }
  });
}

/** The board's header: the stop, its code and where to. What it shows is said under it. */
function boardHeader(data) {
  return header(
    stopName(data.stop),
    [data.stop?.stop_code, data.to_stop ? words.toward(stopName(data.to_stop)) : ""]
      .filter(Boolean)
      .join(" · "),
  );
}

/** A button that is only a picture, with its name for screen readers and on hover. */
function iconButton({ name, label, onClick }) {
  const button = plainButton({ className: "full", onClick });
  button.append(icon(name));
  button.setAttribute("aria-label", label);
  button.title = label;
  return button;
}

/** Ask the host for a display mode; it answers with the one it set, which may be another. */
async function requestMode(mode) {
  try {
    const result = window.openai?.requestDisplayMode
      ? await window.openai.requestDisplayMode({ mode })
      : await request("ui/request-display-mode", { mode });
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
    render(lastResult, true);
    app.querySelector(".full")?.focus();
  }
}

/** The live board's header, with a way to the full screen where the host has one. */
function liveHeader(data) {
  if (!display.modes.includes("fullscreen")) {
    return boardHeader(data);
  }
  const node = el("div", "with-full");
  node.append(
    boardHeader(data),
    iconButton({
      name: "enlarge",
      label: words.fullScreen,
      onClick: () => void requestMode("fullscreen"),
    }),
  );
  return node;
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
  const item = el("li", stock(group.mode));
  const opens = canCallTools && trip.args.line_ref;
  const row = opens
    ? plainButton({ className: "leaves", onClick: () => void openTrip(trip) })
    : el("div", "leaves");
  if (opens) {
    row.dataset.opens = `${trip.args.line_ref} ${trip.time}`;
  }
  const number = String(group.line_number ?? "");
  const badge = el("span", `number${number.length > 2 ? " long" : ""}`);
  badge.append(sr(`${words.modes[group.mode] ?? words.modes.bus}, ${words.line} `), number);
  // A long name may break after its slash, before any word is cut.
  const name = shortPlace(local(group.destination, group.destination_en)) ?? "";
  const place = el("span", "", name.replaceAll("/", "/\u200b"));
  place.dir = "auto";
  const age = freshness(arrival, data);
  const soon = el("span", `soon ${age.kind}`);
  if (age.kind === "planned") {
    soon.append(arrival.eta, el("small", "by", words.timetable));
  } else if (arrival.minutes <= 0) {
    soon.append(words.now);
  } else {
    soon.append(String(arrival.minutes), el("small", "", ` ${words.inMinutes}`));
  }
  row.append(badge, place, soon);
  item.append(row);
  return item;
}

/** A stop's live board as a station sign: every arrival by time, large, with a clock. */
function signBoard(data) {
  const node = el("section", "sign");
  const head = el("header", "sign-head");
  const title = el("h1", "", stopName(data.stop));
  title.dir = "auto";
  const lead = data.live_data_unavailable
    ? words.status.unavailable[0]
    : data.planned_fallback
      ? words.status.behind[0](data.live_data_behind_minutes)
      : (data.estimated ? words.status.estimated : words.status.live)[0];
  title.append(el("small", "", `${lead.replace(/\.$/, "")}. ${words.keepsUp}`));
  const leave = iconButton({
    name: "shrink",
    label: words.leaveFull,
    onClick: () => void requestMode("inline"),
  });
  head.append(title, el("time", "clock", clockNow(data)), leave);
  const arrivals = (data.lines ?? [])
    .flatMap((group) => (group.arrivals ?? []).map((arrival) => ({ group, arrival, data })))
    .filter(({ arrival }) => !arrival.cancelled)
    .toSorted((first, second) => first.arrival.minutes - second.arrival.minutes);
  const list = el("ol");
  list.append(...arrivals.slice(0, SIGN_MOST).map(signRow));
  node.append(head, list);
  return arrivals.length ? [node, ...liveStatus()] : [node, nothingHere(data)];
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
function rangeText(start, end) {
  return ltr(`${clockText(start)}–${clockText(end)}`);
}

/** A planned board's page: a date and a start minute (back into yesterday when negative). */
function page(date, start) {
  if (start < 0) {
    return { date: dayAfter(date, -1), start: start + 1440 };
  }
  if (start >= 1440) {
    return { date: dayAfter(date, 1), start: start - 1440 };
  }
  return { date, start };
}

/** The rows a board counted in trips shows, in order: arrivals, then the planned ones. */
function tripTimes(data) {
  if (Array.isArray(data.departures)) {
    return data.departures.map((departure) => ({
      date: departure.next_day ? dayAfter(data.date, 1) : data.date,
      time: departure.time,
    }));
  }
  const { date } = nowOf(data);
  const live = (data.lines ?? []).flatMap((group) =>
    (group.arrivals ?? []).map((arrival) => ({ date, time: arrival.planned ?? arrival.eta })),
  );
  const later = (data.upcoming ?? []).map((trip) => ({
    date: trip.date ?? date,
    time: trip.time,
  }));
  return [...live, ...later];
}

/**
 * What the board's bar says and where its steps go. Live is "now": the
 * next hour (or the next trips of a picked line); its steps lead into the
 * timetable. A planned board shows its hours, or its trips.
 */
function frameOf(data) {
  const isLive = !Array.isArray(data.departures);
  const trips = data.trips;
  const lineText = data.filter?.line ? words.lineName(data.filter.line) : "";
  const times = tripTimes(data);
  const last = times.at(-1);
  const afterLast = last ? page(last.date, minutesOf(last.time) + 1) : undefined;
  if (isLive) {
    const now = nowOf(data);
    if (now.minutes === undefined) {
      return undefined;
    }
    return {
      center: words.now,
      sub: (trips ? [words.nextTrips(trips), lineText] : [words.nextHour, words.liveWord])
        .filter(Boolean)
        .join(" · "),
      earlier: { ...page(now.date, now.minutes - 120), length: 120 },
      later:
        trips && afterLast
          ? { ...afterLast, trips }
          : { ...page(now.date, now.minutes + (data.window_minutes ?? 60)), length: 120 },
    };
  }
  const start = minutesOf(data.from);
  const end = minutesOf(data.to);
  if (start === undefined || end === undefined) {
    return undefined;
  }
  const length = (end - start + 1440) % 1440 || 120;
  const cut = (data.count ?? data.departures.length) > data.departures.length && last;
  const shownEnd = cut ? minutesOf(last.time) : end;
  return {
    center:
      trips && times.length
        ? rangeText(minutesOf(times[0].time), minutesOf(last.time))
        : rangeText(start, shownEnd),
    sub: [dateText(data.date), trips ? words.nextTrips(trips) : "", trips ? lineText : ""]
      .filter(Boolean)
      .join(" · "),
    earlier: { ...page(data.date, start - 120), length: 120 },
    later: trips
      ? afterLast
        ? { ...afterLast, trips }
        : undefined
      : { ...page(data.date, cut ? shownEnd + 1 : start + length), length },
  };
}

/** A copy of an icon from packages/brand/src/icons, which the build puts in the page once. */
function icon(name) {
  return document
    .getElementById("icons")
    .content.querySelector(`[data-icon="${name}"]`)
    .cloneNode(true);
}

/** A step to the hours (or trips) before or after: what it would show, and the planned board it asks for. */
function stepButton({ data, kind, step }) {
  const back = kind === "earlier";
  const label = back ? words.earlier : words.later;
  const other = step.date === (data.date ?? nowOf(data).date) ? "" : dayName(step.date);
  const hours = step.trips
    ? words.fromTime(clockText(step.start))
    : rangeText(step.start, (step.start + step.length) % 1440);
  const content = () => {
    const text = el("span", "words");
    // The space keeps the button's name "Later 10:00–12:00" for screen readers.
    text.append(
      el("span", "caption", [label, other].filter(Boolean).join(" · ")),
      " ",
      el("span", "time", hours),
    );
    return back ? [icon("back"), text] : [text, icon("forward")];
  };
  const button = controlButton({
    label,
    className: `step ${kind}`,
    content,
    onClick: () =>
      showBoard(
        defined({
          ...controls.args,
          planned: true,
          date: step.date,
          from_time: clockText(step.start),
          trips: step.trips,
        }),
      ),
  });
  return button;
}

/** The bar over a board: what it shows, with steps to earlier and later. */
function timeBar(data) {
  const frame = frameOf(data);
  if (!frame) {
    return [];
  }
  const bar = el("div", "frame");
  const shown = el("p", "shown");
  shown.append(el("span", "range", frame.center), el("span", "day", frame.sub));
  bar.append(shown);
  if (controls.args) {
    bar.prepend(stepButton({ data, kind: "earlier", step: frame.earlier }));
    if (frame.later) {
      bar.append(stepButton({ data, kind: "later", step: frame.later }));
    }
  }
  return [bar];
}

/** The line over the rows that says what the board shows and why, with what to do about it. */
function statusLine(data) {
  const node = el("div", "status");
  node.setAttribute("role", "status");
  const text = el("p");
  let lead;
  let rest;
  let kind;
  let action;
  if (Array.isArray(data.departures)) {
    [lead, rest] = words.status.planned;
    kind = "planned";
    if (controls.args) {
      action = {
        label: words.toNow,
        onClick: () =>
          showBoard(
            defined({
              stop_code: controls.args.stop_code,
              line: controls.args.line,
              line_ref: controls.args.line_ref,
              to_stop: controls.args.to_stop,
              trips: controls.args.trips,
              language: controls.args.language,
            }),
          ),
      };
    }
    rest = rest();
  } else {
    const groups = (data.lines ?? []).filter((group) => group.arrivals?.length);
    const planned = groups.filter((group) => group.arrivals[0].trust === "planned").length;
    const updated = clockOf(data.source_timestamp ?? data.now) ?? "";
    if (data.live_data_unavailable) {
      kind = "old";
      lead = words.status.unavailable[0];
      rest = words.status.unavailable[1]();
    } else if (data.planned_fallback) {
      kind = "aging";
      lead = words.status.behind[0](data.live_data_behind_minutes);
      rest = words.status.behind[1]();
    } else if (planned && planned < groups.length) {
      kind = "live";
      lead = words.status.partly[0](groups.length - planned, planned);
      rest = words.status.partly[1]();
    } else {
      const estimated = data.estimated ? words.status.estimated : words.status.live;
      kind = "live";
      lead = estimated[0];
      rest = estimated[1](updated);
    }
    if ((data.live_data_unavailable || data.planned_fallback) && canCallTools && live.args) {
      action = { label: words.tryNow, onClick: refresh };
    }
  }
  text.append(el("b", kind, lead), /[.!?]$/.test(lead) ? " " : ". ", rest);
  node.append(text);
  if (action) {
    node.append(
      controlButton({
        label: action.label,
        className: "button outlined more",
        onClick: action.onClick,
      }),
    );
  }
  return node;
}

/** Why a board has nothing in its hours, the next trip, and what to tap. */
function nothingHere(data) {
  const box = el("div", "nothing");
  const isLive = !Array.isArray(data.departures);
  const when = data.trips
    ? words.when.day
    : isLive
      ? words.when.hour
      : words.when.range(data.from, data.to);
  const next = data.next_departure;
  // A live board can be empty while the timetable has a trip within its hour: then live times are what is missing.
  const now = isLive ? nowOf(data) : undefined;
  const untilNext =
    now && next?.time && next.date === now.date
      ? minutesOf(next.time) - (now.minutes ?? 0)
      : undefined;
  const inWindow = untilNext !== undefined && untilNext <= (data.window_minutes ?? 60);
  box.append(
    el(
      "p",
      "why",
      inWindow
        ? words.noLiveTimes
        : words.noTrips({
            line: data.filter?.line,
            toStop: data.to_stop ? stopName(data.to_stop) : undefined,
            when,
          }),
    ),
  );
  const actions = el("div", "actions");
  if (next?.time) {
    const today = isLive ? nowOf(data).date : data.date;
    box.append(
      el("p", "note", words.nextTrip(next.time, next.date !== today ? dateText(next.date) : "")),
    );
    if (controls.args) {
      actions.append(
        controlButton({
          label: words.showFrom(next.time),
          className: "button outlined more",
          onClick: () =>
            showBoard(
              defined({
                ...controls.args,
                planned: true,
                date: next.date,
                from_time: next.time,
                trips: controls.args.trips,
              }),
            ),
        }),
      );
    }
  } else if (next === null) {
    box.append(el("p", "note", words.noneInDay));
  }
  if (controls.args && (controls.args.line || controls.args.line_ref)) {
    const { line: _line, line_ref: _ref, trips: _trips, ...rest } = controls.args;
    actions.append(
      controlButton({
        label: words.allLines,
        className: "button outlined more",
        onClick: () => showBoard(rest),
      }),
    );
  }
  if (actions.childElementCount) {
    box.append(actions);
  }
  return box;
}

/** The live board of a stop: now, or the next trips of a picked line. */
function liveBoard(data) {
  const parts = [liveHeader(data), ...boardControls(data), ...timeBar(data)];
  const groups = (data.lines ?? []).filter((group) => group.arrivals?.length);
  const later = data.upcoming ?? [];
  if (!groups.length && !later.length) {
    parts.push(statusLine(data), nothingHere(data), ...liveStatus());
    return parts;
  }
  parts.push(statusLine(data));
  if (groups.length) {
    groups.sort((first, second) => first.arrivals[0].minutes - second.arrivals[0].minutes);
    const table = board(words.live, [words.line, words.to, words.arrives], true);
    table.append(...groups.map((group) => liveRow(group, data)));
    // No key to the colours: riders know them from apps like Moovit, and each time's words are on it.
    parts.push(collapsible(table, "tbody", ROW_LIMIT));
  }
  if (later.length) {
    parts.push(el("p", "later-title", words.laterByTimetable));
    const table = board(words.planned, [words.line, words.to, words.departs], false);
    table.createTBody().append(...later.map((trip) => plannedRow(trip, data)));
    parts.push(table);
  }
  const source = String(data.source ?? "").split(" (")[0];
  if (source) {
    parts.push(el("p", "note", `${words.source}: ${ltr(source)}.`));
  }
  parts.push(...liveStatus());
  return parts;
}

/** One planned departure: line, destination, time and platform. */
function plannedRow(departure, data) {
  const row = el("tr", `plain ${stock(departure.mode)}`);
  row.append(stub(departure));
  const to = el("td", "to");
  const destination = el("strong", "", local(departure.to, departure.to_en));
  destination.dir = "auto";
  to.append(destination, el("span", "", operatorName(departure.operator)));
  const notes = [
    departure.arrives_at_to_stop ? words.there(departure.arrives_at_to_stop) : "",
    departure.drop_off_only ? words.dropOff : "",
    departure.boarding_only ? words.boarding : "",
  ].filter(Boolean);
  if (notes.length) {
    to.append(el("span", "", notes.join(" · ")));
  }
  row.append(to);
  const time = el("td", "time");
  time.append(el("b", "", departure.time));
  if (departure.next_day) {
    time.append(el("span", "state", words.nextDay));
  }
  if (departure.platform) {
    time.append(el("span", "state", `${words.platform} ${departure.platform}`));
  }
  row.append(time);
  const day = departure.date ?? data.date;
  opensTrip(row, {
    args: defined({
      line_ref: departure.line_ref,
      stop_code: data.stop?.stop_code,
      time: departure.time,
      date: departure.next_day && day ? dayAfter(day, 1) : day,
    }),
    line: departure,
    stop: data.stop,
    time: departure.time,
  });
  return row;
}

/** The planned timetable of a stop. */
function plannedBoard(data) {
  const parts = [boardHeader(data), ...boardControls(data), ...timeBar(data), statusLine(data)];
  if (!data.departures.length) {
    parts.push(nothingHere(data));
    return parts;
  }
  const table = board(words.planned, [words.line, words.to, words.departs], false);
  table.createTBody().append(...data.departures.map((departure) => plannedRow(departure, data)));
  parts.push(collapsible(table, "tr.plain", ROW_LIMIT));
  const total = data.count ?? data.departures.length;
  if (total > data.departures.length && !data.trips) {
    parts.push(el("p", "note", words.shown(data.departures.length, total)));
  }
  return parts;
}

/** A plain button that does one thing in the view. */
function plainButton({ className, label, onClick }) {
  const button = el("button", className, label);
  button.type = "button";
  button.addEventListener("click", onClick);
  return button;
}

/** A small filled picture of a vehicle: a bus, or a train. */
function wagon(mode) {
  const node = el("span", "wagon");
  node.append(icon(stock(mode) === "bus" ? "bus" : "train"));
  return node;
}

/** The page on top, or undefined when the model's own result shows. */
function topPage() {
  return pages.at(-1);
}

/** The way back to what is under a page. */
function backButton() {
  const beneath = topPage().under?.result ?? lastResult;
  const under = pages.at(-2)?.kind ?? (isLine(resultData(beneath)) ? "line" : "board");
  const label = { trip: words.back, line: words.backToMap, board: words.backToBoard }[under];
  const button = plainButton({ className: "link back", onClick: goBack });
  const side = icon("back");
  side.classList.add("side");
  button.append(side, label);
  return button;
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
  render(lastResult, true);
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
  render(lastResult, true);
  showTop();
  status.textContent = words.loading;
  try {
    const data = resultData(await callTool(page.tool, page.args));
    if (!Array.isArray(data?.stops)) {
      throw new Error("load failed");
    }
    keepPage(page, data);
  } catch {
    page.failed = true;
  }
  status.textContent = "";
  if (topPage() === page) {
    startLive();
    render(lastResult, true);
  }
}

/** Keep a page's fresh data. */
function keepPage(page, data) {
  if (page.kind === "trip") {
    keepTrip(page, data);
  } else {
    page.data = data;
  }
}

/** Keep a trip's fresh data, and ask from now on for exactly that run: by its start, not a stop's time. */
function keepTrip(page, data) {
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
    const result = await callTool(
      "refresh_stop_board",
      defined({ stop_code: code, language: controls.args?.language }),
    );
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
      render(result, false, true);
      showTop();
    }
  } catch {
    stopFailed = true;
    render(lastResult, true);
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
        ? freshness({ trust: "estimated", data_age_seconds: data.data_age_seconds }, data).kind
        : "planned",
    mine: yourStopOf(page),
  };
}

/** Index of the reader's stop on a run; a line that comes back to a stop has it twice, so by its time too. */
function yourStopOf(page) {
  const stops = page.data.stops;
  const code = page.stop?.stop_code;
  const exact = stops.findIndex((stop) => stop.stop_code === code && stop.planned === page.time);
  return exact >= 0 ? exact : stops.findIndex((stop) => stop.stop_code === code);
}

/** When a run is at a stop: the time, and the planned one struck through when it moved. */
function timeAtStop(stop, run) {
  const time = stop.expected ?? stop.planned;
  const node = el("span", `at ${stop.expected ? run.kind : ""}`);
  const moved = Math.abs(((minutesOf(time) - minutesOf(stop.planned) + 2160) % 1440) - 720);
  if (moved > 2 || (moved > 0 && run.mode === "rail")) {
    node.append(
      sr(`${words.scheduledFor} `),
      el("s", "", stop.planned),
      sr(` ${words.expectedAt} `),
    );
  }
  node.append(el("time", "", time));
  return node;
}

/** The reader's stop over the run's stops: how long until the vehicle is there. */
function yourStop(run) {
  const stop = run.data.stops[run.mine];
  if (!stop) {
    return [];
  }
  const box = el("div", "mine");
  const text = el("div");
  text.append(el("p", "your", words.yourStop), el("strong", "", stopName(stop)));
  const time = el("p", `when ${stop.expected ? run.kind : ""}`);
  const now = nowOf(run.data);
  const left = minutesBetween(clockText(now.minutes ?? 0), stop.expected ?? stop.planned);
  if (stop.passed) {
    time.append(words.passedAt(stop.planned));
  } else {
    // Minutes only for a trip of the coming hour: a planned one may be of another day.
    if (run.data.date === now.date && left <= 60) {
      time.append(el("b", "", left === 0 ? words.now : left));
      if (left > 0) {
        time.append(` ${words.inMinutes}`);
      }
    }
    time.append(timeAtStop(stop, run));
  }
  box.append(text, time);
  return [box];
}

/** What a trip's times rest on, over its stops. */
function tripStatus(run, cancelled) {
  const node = el("div", "status");
  const text = el("p");
  if (run.data.trust === "estimated" && run.seen) {
    const place = run.seen.at_stop ?? run.seen.after_stop;
    text.append(
      el("b", run.kind, lateWords(run.data.delay_minutes ?? 0)),
      ". ",
      words.lastSeen(stopName(place)),
    );
  } else {
    const [lead, rest] = words.tripState[cancelled ? "cancelled" : run.data.state];
    text.append(el("b", "planned", lead), ". ", rest);
  }
  node.append(text);
  return node;
}

/** A row on the standing strip: its mark, then what it says. */
function runRow({ mark: shape, className, content }) {
  const item = el("li", className);
  const bar = el("span", "bar");
  bar.append(shape);
  item.append(bar, ...content);
  return item;
}

/** One stop of a run; tapping it opens that stop's board. */
function runStop({ stop, index, run }) {
  const isMine = index === run.mine;
  const isLast = index === run.data.stops.length - 1;
  const name = plainButton({
    className: "name",
    onClick: () => void openStop(stop.stop_code),
  });
  if (isMine || isLast) {
    name.append(el("small", "", isMine ? words.yourStop : words.lastStop));
  }
  const text = el("span", "", stopName(stop));
  text.dir = "auto";
  name.append(text);
  const notes = [
    stop.platform ? `${words.platform} ${stop.platform}` : "",
    stop.drop_off_only ? words.dropOff : "",
    stop.boarding_only ? words.boarding : "",
    stop.next_day ? words.nextDay : "",
  ].filter(Boolean);
  if (notes.length) {
    name.append(el("small", "", notes.join(" · ")));
  }
  return runRow({
    mark: el("i", index <= run.seenAt ? "hole" : "ahead"),
    className: [stop.passed ? "gone" : "", isMine ? "yours" : ""].filter(Boolean).join(" "),
    content: [name, stop.passed ? el("span", "was", stop.planned) : timeAtStop(stop, run)],
  });
}

/** Where the vehicle was when it last reported, between the stops. */
function vehicleRow(run) {
  const kind = freshness(
    { trust: "estimated", data_age_seconds: run.seen.data_age_seconds },
    run.data,
  ).kind;
  const text = el("span", "here");
  text.append(
    el("b", "", words.here[run.mode] ?? words.here.bus),
    el(
      "small",
      kind,
      `${lateWords(run.seen.delay_minutes ?? 0)}, ${seenWords(run.seen.data_age_seconds)}`,
    ),
  );
  return runRow({ mark: wagon(run.mode), className: "", content: [text] });
}

/** Stops folded into one row that opens them. */
function foldedRow({ label, onClick }) {
  return runRow({
    mark: el("i", "folded"),
    className: "",
    content: [plainButton({ className: "link under", label, onClick })],
  });
}

/**
 * Which stops of a run to fold: the ones long passed, and the ones far
 * past the reader's stop (or past the next ones, without it).
 */
function foldsOf(run, open) {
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
function runList(run, page) {
  const list = el("ol", `run ${stock(run.mode)}`);
  const stops = run.data.stops;
  const last = stops.length - 1;
  const folds = foldsOf(run, page.open);
  const openFold = (name) => () => {
    page.open.add(name);
    render(lastResult, true);
  };
  if (folds.before) {
    const label = run.seen ? words.passedStops(folds.before) : words.moreStops(folds.before);
    list.append(foldedRow({ label, onClick: openFold("before") }));
  }
  stops.forEach((stop, index) => {
    if (index === folds.after + 1 && index < last) {
      const label = words.moreStops(last - folds.after - 1);
      list.append(foldedRow({ label, onClick: openFold("after") }));
    }
    if (index >= folds.before && (index <= folds.after || index === last)) {
      list.append(runStop({ stop, index, run }));
    }
    if (run.seen && index === run.seenAt) {
      list.append(vehicleRow(run));
    }
  });
  return list;
}

/** The shape of a page whose answer has not come yet. */
function coming() {
  const node = el("div", "coming");
  node.append(el("p", "note", words.loading));
  for (let row = 0; row < 5; row += 1) {
    node.append(el("i"));
  }
  return node;
}

/** Where a line goes, short enough for a title: without the city, and without "drop-off only" in the stop's name. */
function shortPlace(name) {
  return name.replace(/,[^,]*$/, "").replace(/\s*\/\s*(הורדה|Disembark|Drop-?off|Alight)$/i, "");
}

/** The line's stub, where it goes, and a line of details under that. */
function pageHead(line, details) {
  const head = el("div", `trip-head ${stock(line.mode)}`);
  const number = String(line.line_number ?? "");
  const badge = el("span", `stub${number.length > 3 ? " long" : ""}`);
  badge.append(sr(`${words.modes[line.mode] ?? words.modes.bus}, ${words.line} `), number);
  const title = el("h1", "", shortPlace(local(line.to, line.to_en)));
  title.dir = "auto";
  const text = el("div");
  text.append(title, el("p", "", details.filter(Boolean).join(" · ")));
  head.append(badge, text);
  return head;
}

/** A page that did not load, and the way to try again. */
function failedBox(page) {
  const box = el("div", "nothing");
  const actions = el("div", "actions");
  actions.append(
    plainButton({
      className: "button outlined more",
      label: words.tryAgain,
      onClick: () => void loadPage(page),
    }),
  );
  box.append(el("p", "why", words.tripFailed), actions);
  return box;
}

/** Unfolds all of a page's stops, or folds them back. */
function allStopsButton(state, folds, count) {
  const all = folds.every((fold) => state.open.has(fold));
  return plainButton({
    className: "button outlined more",
    label: all ? words.fewerStops : words.allStops(count),
    onClick: () => {
      state.open = new Set(all ? [] : folds);
      render(lastResult, true);
    },
  });
}

/** What a page says at its end: a stop that did not open, or updates that stopped. */
function pageNotes() {
  return [...(stopFailed ? [el("p", "note", words.loadFailed)] : []), ...liveStatus()];
}

/** The trip page: one run of a line, stop by stop, over the board it was opened from. */
function tripPage(page) {
  const { data } = page;
  const line = data?.line ?? page.line;
  const left =
    data && (data.state !== "not_started" && !page.cancelled ? words.leftAt : words.leavesAt);
  const parts = [
    backButton(),
    pageHead(line, [operatorName(line.operator), left ? left(data.departs) : ""]),
  ];
  if (page.failed && !data) {
    return [...parts, failedBox(page)];
  }
  if (!data) {
    return [...parts, coming()];
  }
  const run = runOf(page);
  parts.push(...yourStop(run), tripStatus(run, page.cancelled), runList(run, page));
  const folds = foldsOf(run, new Set());
  const actions = el("div", "actions");
  if (folds.before || folds.after < data.stops.length - 1) {
    actions.append(allStopsButton(page, ["before", "after"], data.stops.length));
  }
  // Back leads to the line's map when the trip was opened from it.
  const under = pages.at(-2) ?? { data: resultData(lastResult) };
  if (!(isLine(under.data) && under.data.line.line_ref === line.line_ref)) {
    const button = plainButton({
      className: "button outlined more",
      label: words.onMap(line.line_number),
      onClick: () => void openLine({ line, picked: { trip: `${data.date} ${data.departs}` } }),
    });
    button.dataset.opens = "line";
    actions.append(button);
  }
  parts.push(actions);
  parts.push(...pageNotes());
  return parts;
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
      index: exact >= 0 ? exact : nearestStop(data.stops, vehicle),
      kind: freshness({ trust: "estimated", data_age_seconds: seconds }, data).kind,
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
function nearestStop(stops, vehicle) {
  const east = Math.cos((vehicle.lat * Math.PI) / 180);
  const away = stops.map((stop) =>
    Math.hypot(stop.lat - vehicle.lat, (stop.lon - vehicle.lon) * east),
  );
  return away.indexOf(Math.min(...away.filter(Number.isFinite)));
}

/** Open the trip a vehicle is on. */
function openVehicle(vehicle, line) {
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
  const opens = canCallTools && index < last;
  const name = opens
    ? plainButton({ className: "name", onClick: () => void openStop(stop.stop_code) })
    : el("span", "name");
  const text = el("span", "", stopName(stop));
  text.dir = "auto";
  name.append(text);
  const notes = [
    stop.drop_off_only ? words.dropOff : "",
    stop.boarding_only ? words.boarding : "",
  ].filter(Boolean);
  if (notes.length) {
    name.append(el("small", "", notes.join(" · ")));
  }
  const minutes = stop.minutes_from_start;
  return runRow({
    mark: el("i", "ahead"),
    className: [index === 0 || index === last ? "end" : "", picked ? "picked" : ""]
      .filter(Boolean)
      .join(" "),
    content: [
      name,
      ...(minutes === undefined ? [] : [el("span", "was", `${minutes} ${words.inMinutes}`)]),
    ],
  });
}

/** A vehicle on the line, between the stops it is between. */
function lineVehicle({ vehicle, line, picked }) {
  const text = el("span", vehicle.kind, vehicle.says);
  let row = el("span", "rides");
  if (canOpen(vehicle)) {
    row = plainButton({ className: "rides", onClick: () => openVehicle(vehicle, line) });
    row.dataset.opens = `${line.line_ref} ${vehicle.trip_scheduled_start}`;
    text.append(sr(`. ${words.followTrip}`));
  }
  text.prepend(sr(`${words.modes[line.mode] ?? words.modes.bus}: `));
  row.append(text);
  if (canOpen(vehicle)) {
    const side = icon("forward");
    side.classList.add("side");
    row.append(side);
  }
  return runRow({
    mark: wagon(line.mode),
    className: picked ? "picked" : "",
    content: [row],
  });
}

/**
 * The line's stops on its strip, each vehicle in its place among them.
 * Stops with nothing near them are folded, so the vehicles stay close together.
 */
function lineList({ data, vehicles, state }) {
  const list = el("ol", `run ${stock(data.line.mode)}`);
  const last = data.stops.length - 1;
  const shown = new Set([0, last, state.picked?.stop]);
  for (const { index } of vehicles) {
    shown.add(index);
    shown.add(index + 1);
  }
  if (!vehicles.length) {
    for (let index = 0; index < STOP_LIMIT; index += 1) {
      shown.add(index);
    }
  }
  let folded = [];
  const add = (index) =>
    list.append(lineStop({ data, index, picked: index === state.picked?.stop }));
  const closeFold = () => {
    const name = `from ${folded[0]}`;
    // Folding one or two stops saves nothing.
    if (folded.length < 3 || state.open.has(name) || state.open.has("all")) {
      folded.forEach(add);
    } else {
      list.append(
        foldedRow({
          label: words.moreStops(folded.length),
          onClick: () => {
            state.open.add(name);
            render(lastResult, true);
          },
        }),
      );
    }
    folded = [];
  };
  data.stops.forEach((_stop, index) => {
    if (!shown.has(index)) {
      folded.push(index);
      return;
    }
    closeFold();
    add(index);
    for (const vehicle of vehicles) {
      if (vehicle.index === index) {
        const picked = state.picked?.trip === vehicle.trip;
        list.append(lineVehicle({ vehicle, line: data.line, picked }));
      }
    }
  });
  return list;
}

/** A line: where it goes, the map with its vehicles, and its stops with the vehicles between them. */
function lineView(data, state) {
  const line = data.line;
  const vehicles = vehiclesOf(data);
  const mode = stock(line.mode);
  const parts = [
    pageHead(line, [
      operatorName(line.operator),
      data.vehicles ? words.onWay(vehicles.length, mode) : "",
      words.stops(data.stops.length),
      data.vehicles || data.live_data_unavailable ? "" : dateText(data.date),
    ]),
  ];
  if (data.map?.features?.length > 1) {
    parts.push(lineMap({ data, vehicles, state }));
  }
  if (data.live_data_unavailable || data.vehicles?.length === 0) {
    parts.push(el("p", "note", words.noVehicles));
  }
  parts.push(lineList({ data, vehicles, state }));
  if (data.stops.length > STOP_LIMIT + 2) {
    const actions = el("div", "actions");
    actions.append(allStopsButton(state, ["all"], data.stops.length));
    parts.push(actions);
  }
  return [...parts, ...pageNotes()];
}

/** A line's map opened from one of its trips. */
function linePage(page) {
  if (page.data) {
    return [backButton(), ...lineView(page.data, page)];
  }
  const head = pageHead(page.line, [operatorName(page.line.operator)]);
  return [backButton(), head, page.failed ? failedBox(page) : coming()];
}

/** The arguments that redraw a live board from its data; undefined for anything else. */
function boardArgs(data) {
  if (!data || !Array.isArray(data.lines) || !data.stop?.stop_code) {
    return undefined;
  }
  const args = {
    stop_code: data.stop.stop_code,
    line: data.filter?.line,
    line_ref: data.filter?.line_ref,
    to_stop: data.filter?.to_stop,
    trips: data.trips,
    language: data.view_language,
  };
  return Object.fromEntries(Object.entries(args).filter(([, value]) => value !== undefined));
}

/** Call one of the server's tools: through the Apps SDK, else through the host (MCP Apps). */
async function callTool(name, args) {
  if (typeof window.openai?.callTool === "function") {
    return await window.openai.callTool(name, args);
  }
  return await request("tools/call", { name, arguments: args });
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
function updateControls(data, keep) {
  controls.args = canCallTools ? argsOf(data) : undefined;
  controls.failed = false;
  const lines = linesOf(data);
  if (!keep) {
    controls.allLines = lines;
  } else if (!controls.args?.line && !controls.args?.line_ref) {
    controls.allLines = [...new Set([...controls.allLines, ...lines])];
  }
}

/** Draw the board for other arguments, from inside the view (no new chat message). */
async function showBoard(args) {
  if (controls.busy) {
    return;
  }
  controls.busy = true;
  app.setAttribute("aria-busy", "true");
  status.textContent = words.loading;
  const line = app.querySelector(".status p");
  if (line) {
    line.replaceChildren(el("b", "planned", words.loading));
  }
  try {
    const result = await callTool("refresh_stop_board", defined(args));
    if (!result || result.isError || !argsOf(resultData(result))) {
      throw new Error("load failed");
    }
    controls.busy = false;
    render(result, false, true);
  } catch {
    controls.busy = false;
    controls.failed = true;
    render(lastResult, true);
  } finally {
    app.removeAttribute("aria-busy");
    status.textContent = "";
  }
}

/** A control button; `pressed` makes it a toggle. It shows loading until the board redraws. */
function controlButton({ label, className, pressed, onClick, loadingLabel, content }) {
  const button = el("button", className, content ? undefined : label);
  if (content) {
    button.append(...content());
  }
  button.type = "button";
  button.dataset.label = label;
  if (pressed !== undefined) {
    button.setAttribute("aria-pressed", String(pressed));
  }
  button.addEventListener("click", () => {
    if (controls.busy) {
      return;
    }
    button.classList.add("loading");
    if (loadingLabel) {
      button.textContent = loadingLabel;
    }
    // Nothing redrew the board: the button goes back as it was.
    void Promise.resolve(onClick()).finally(() => {
      if (button.isConnected) {
        button.classList.remove("loading");
        if (content) {
          button.replaceChildren(...content());
        } else {
          button.textContent = label;
        }
      }
    });
  });
  return button;
}

/** "HH:MM" of minutes since midnight. */
function clockText(minutes) {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

/** The date (YYYY-MM-DD) some days after another. */
function dayAfter(date, days) {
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

/** The controls over a board: a chip for each line. */
function boardControls(data) {
  if (!controls.args) {
    return [];
  }
  const args = controls.args;
  const planned = args.planned === true;
  const base = { stop_code: args.stop_code, to_stop: args.to_stop, language: args.language };
  // No live/planned switch: a live board already shows the real time, and the timetable where there is none.
  const parts = [];
  const lines = controls.allLines.length ? controls.allLines : linesOf(data);
  if (lines.length > 1 || args.line || args.line_ref) {
    const keep = planned ? { planned: true, date: args.date, from_time: args.from_time } : {};
    // A picked line shows its next trips, whatever the hour; all lines show the hour.
    const chips = el("div", "chips fading");
    chips.setAttribute("role", "group");
    chips.setAttribute("aria-label", words.lines);
    const all = !args.line && !args.line_ref;
    chips.append(
      controlButton({
        label: words.allLines,
        className: "chip",
        pressed: all,
        onClick: () => showBoard({ ...base, ...keep }),
      }),
      ...lines.map((line) =>
        controlButton({
          label: line,
          className: "chip",
          pressed: args.line === line,
          onClick: () => showBoard({ ...base, ...keep, line, trips: LINE_TRIPS }),
        }),
      ),
    );
    parts.push(chips);
  }
  if (controls.failed) {
    parts.push(el("p", "note", words.loadFailed));
  }
  return parts;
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
    render(lastResult, true);
    return;
  }
  const wait = Math.min(REFRESH_MS * 2 ** live.failures, MAX_WAIT_MS);
  live.timer = setTimeout(() => void refresh(), wait);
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
    const result = await callTool(tool, args);
    if (turn !== live.turn) {
      return;
    }
    const data = resultData(result);
    const isPage = page && page.kind !== "board";
    if (
      !result ||
      result.isError ||
      !(isPage || isLine(resultData(lastResult)) ? Array.isArray(data?.stops) : boardArgs(data))
    ) {
      throw new Error("refresh failed");
    }
    live.failures = 0;
    if (isPage) {
      keepPage(page, data);
      if (page.kind === "trip" && !isMoving(data)) {
        live.args = undefined;
      }
    }
    render(isPage ? lastResult : result, true);
  } catch {
    if (turn !== live.turn) {
      return;
    }
    live.failures += 1;
    render(lastResult, true);
  }
  scheduleRefresh();
}

/** The line under a live board that says it updates itself, or that it stopped. */
function liveStatus() {
  if (!canCallTools || !live.args) {
    return [];
  }
  if (live.paused) {
    const button = el("button", "button outlined more refresh", words.refresh);
    button.type = "button";
    button.addEventListener("click", () => {
      live.since = Date.now();
      live.failures = 0;
      live.paused = false;
      void refresh();
    });
    return [el("p", "note", words.livePaused(live.pausedAfterMs / 60_000)), button];
  }
  return live.failures ? [el("p", "note", words.refreshFailed)] : [];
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
  if (data.line && Array.isArray(data.stops)) {
    return lineView(data, lineState);
  }
  return [el("p", "empty", words.noData)];
}

/** Web Mercator pixel position of a [lon, lat] at a zoom level (256 px tiles). */
function mercator([lon, lat], zoom) {
  const world = 256 * 2 ** zoom;
  const sin = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180);
  return [
    ((lon + 180) / 360) * world,
    (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * world,
  ];
}

/**
 * Where a map's places go in a picture of this width: as tall as the line
 * needs, and at the closest zoom that fits it (any zoom, not only the tiles' whole ones).
 */
function mapFrame(bbox, width) {
  const [west, south, east, north] = bbox;
  const pad = 40;
  const [left, bottom] = mercator([west, south], 0);
  const [right, top] = mercator([east, north], 0);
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
      const [x, y] = mercator(position, 0);
      return [x * scale - originX, y * scale - originY];
    },
  };
}

/** The map's OpenStreetMap tiles; `onFail` when the host blocks them or the reader is offline. */
function mapTiles({ width, height, scale, originX, originY }, onFail) {
  const zoom = Math.min(16, Math.max(0, Math.round(Math.log2(scale))));
  const size = (256 * scale) / 2 ** zoom;
  const lastTile = 2 ** zoom - 1;
  const images = [];
  for (let tileX = Math.floor(originX / size); tileX * size < originX + width; tileX++) {
    for (let tileY = Math.floor(originY / size); tileY * size < originY + height; tileY++) {
      if (tileX < 0 || tileY < 0 || tileX > lastTile || tileY > lastTile) {
        continue;
      }
      const image = shape("image", {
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
function shape(tag, attributes, text) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(attributes)) {
    node.setAttribute(key, String(value));
  }
  if (text) {
    node.textContent = text;
  }
  return node;
}

/** Where a vehicle is drawn: where it reported, but on the line when it is on its way between two stops. */
function vehicleSpot(vehicle, spots) {
  const [x, y] = vehicle.spot;
  const from = spots[vehicle.index];
  const to = spots[vehicle.index + 1];
  if (!from || !to) {
    return from ?? [x, y];
  }
  const [spanX, spanY] = [to[0] - from[0], to[1] - from[1]];
  const length = spanX ** 2 + spanY ** 2 || 1;
  const along = Math.min(1, Math.max(0, ((x - from[0]) * spanX + (y - from[1]) * spanY) / length));
  return [from[0] + spanX * along, from[1] + spanY * along];
}

/** A line over OpenStreetMap tiles: its stops, its vehicles, and what the reader tapped. */
function lineMap({ data, vehicles, state }) {
  const width = Math.round(Math.min(680, Math.max(260, app.clientWidth - 4)));
  const frame = mapFrame(data.map.bbox, width);
  const svg = shape("svg", {
    viewBox: `0 0 ${width} ${frame.height}`,
    role: "img",
    "aria-label": words.map(data.stops.length),
    direction: "ltr",
  });
  const credit = el("span");
  const copyright = el("a", "", "© OpenStreetMap contributors");
  copyright.href = "https://www.openstreetmap.org/copyright";
  copyright.lang = "en";
  credit.append(copyright);
  const tiles = shape("g", {});
  tiles.append(
    ...mapTiles(frame, () => {
      // Blocked by the host or offline: keep the plain map, drop the credit.
      tiles.replaceChildren();
      credit.hidden = true;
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
  // The line in its stock, edged in ink, like the strips on the website.
  const stockColor = color(`--stock-${stock(data.line.mode).replace("_", "-")}`);
  svg.append(
    shape("polyline", { ...path, stroke: "#000", "stroke-width": 9 }),
    shape("polyline", { ...path, stroke: stockColor, "stroke-width": 6 }),
  );
  spots.forEach(([cx, cy], index) => {
    const picked = index === state.picked?.stop;
    const strong = picked || index === 0 || index === spots.length - 1;
    svg.append(
      shape("circle", {
        cx,
        cy,
        r: picked ? 8 : strong ? 6 : 3.25,
        fill: strong ? "#000" : "#fff",
        stroke: strong ? "#fff" : "#000",
        "stroke-width": picked ? 3 : 1.75,
      }),
    );
  });
  const drawn = vehicles.map((vehicle) => {
    const [x, y] = vehicleSpot(
      { ...vehicle, spot: frame.place([vehicle.lon, vehicle.lat]) },
      spots,
    );
    return { vehicle, x, y };
  });
  for (const { vehicle, x, y } of drawn) {
    const picked = state.picked?.trip === vehicle.trip;
    const size = picked ? 34 : 28;
    svg.append(
      shape("rect", {
        x: x - size / 2,
        y: y - size / 2,
        width: size,
        height: size,
        rx: 3,
        fill: "#000",
        stroke: "#fff",
        "stroke-width": picked ? 3 : 2,
      }),
      shape("path", {
        d: icon(stock(data.line.mode) === "bus" ? "bus" : "train").firstElementChild.getAttribute(
          "d",
        ),
        fill: "#fff",
        transform: `translate(${x - 9} ${y - 9}) scale(0.75)`,
      }),
    );
  }
  // Stops stand closer together than a finger is wide: a tap takes the nearest vehicle, else the nearest stop.
  svg.addEventListener("click", (event) => {
    const box = svg.getBoundingClientRect();
    const tapX = ((event.clientX - box.left) * width) / box.width;
    const tapY = ((event.clientY - box.top) * frame.height) / box.height;
    const nearest = (places) => {
      const away = places.map(([x, y]) => Math.hypot(x - tapX, y - tapY));
      const least = Math.min(...away);
      return least <= TAP_REACH ? away.indexOf(least) : -1;
    };
    const vehicle = nearest(drawn.map(({ x, y }) => [x, y]));
    const stop = nearest(spots);
    state.picked =
      vehicle >= 0 ? { trip: drawn[vehicle].vehicle.trip } : stop >= 0 ? { stop } : undefined;
    render(lastResult, true);
  });
  const container = el("div", "map");
  const card = pickedCard({ data, vehicles, picked: state.picked });
  container.append(svg, ...card);
  const bar = el("div", "bar");
  if (!card.length && canCallTools) {
    bar.append(el("span", "", words.tapMap));
  }
  bar.append(credit, mapLink(data.map.bbox, frame.scale));
  container.append(bar);
  return container;
}

/** The same place on OpenStreetMap's own site. */
function mapLink([west, south, east, north], scale) {
  const lat = ((south + north) / 2).toFixed(5);
  const lon = ((west + east) / 2).toFixed(5);
  const link = el("a", "", words.openMap);
  link.href = `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=${Math.floor(Math.log2(scale))}/${lat}/${lon}`;
  link.target = "_blank";
  link.rel = "noopener";
  return link;
}

/** What was tapped on the map, with the one thing to do about it. */
function pickedCard({ data, vehicles, picked }) {
  const vehicle = vehicles.find((candidate) => candidate.trip === picked?.trip);
  const stop = data.stops[picked?.stop];
  if (!vehicle && !stop) {
    return [];
  }
  const card = el("div", "picked-card");
  card.setAttribute("role", "status");
  const text = el("p");
  const button = (label, onClick) =>
    plainButton({ className: "button outlined more", label, onClick });
  if (vehicle) {
    text.append(
      el("strong", "", words.near(stopName(data.stops[vehicle.index]))),
      el("small", vehicle.kind, vehicle.says),
    );
    card.append(text);
    if (canOpen(vehicle)) {
      card.append(button(words.openTrip, () => openVehicle(vehicle, data.line)));
    }
    return [card];
  }
  text.append(
    el("strong", "", stopName(stop)),
    el("small", "", words.fromStart(stop.minutes_from_start ?? 0)),
  );
  card.append(text);
  if (canCallTools && picked.stop < data.stops.length - 1) {
    card.append(button(words.openStop, () => void openStop(stop.stop_code)));
  }
  return [card];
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
    const result = await request("ui/open-link", { url });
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

/** The trip on screen, in words the model reads (English, whatever the view's language). */
function tripSummary(data) {
  const name = (place) => `${place.name_en ?? place.name} (stop ${place.stop_code})`;
  const line = data.line ?? {};
  const next = data.next_stop;
  const place = data.last_seen?.at_stop ?? data.last_seen?.after_stop;
  const seen =
    data.trust === "estimated" && place
      ? ` It was last seen near ${name(place)}, ${data.delay_minutes ?? 0} minutes behind its timetable.`
      : " Its times are from the timetable, with no recent position.";
  const ahead = next
    ? ` Next stop: ${name(next)} at ${next.expected ?? next.planned}.`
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

/** What is on screen, in words the model reads: a trip, a line's map, or a stop's board. */
function screenSummary(data) {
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
  const name = (place) => `${place.name_en ?? place.name} (stop ${place.stop_code})`;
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
    data.to_stop ? `to ${name(data.to_stop)}` : "",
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
  const text = `The stop board the user sees now shows ${shows} at ${name(data.stop)}${filters.length ? `, ${filters.join(", ")}` : ""}.${state}${listed} This is what the user is looking at, which may differ from the tool result you got.`;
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

/**
 * Tell the host what the board shows now, after the reader or a refresh
 * changed it, so the model answers about the board on screen (MCP Apps
 * ui/update-model-context; the Apps SDK's widget state).
 */
function tellModel(data, changed) {
  const summary = screenSummary(data);
  if (!summary || summary.text === toldModel) {
    return;
  }
  toldModel = summary.text;
  if (!changed) {
    return;
  }
  if (hostCapabilities.updateModelContext) {
    request("ui/update-model-context", {
      content: [{ type: "text", text: summary.text }],
      structuredContent: summary.board,
    }).catch(() => {});
  }
  if (typeof window.openai?.setWidgetState === "function") {
    void Promise.resolve(window.openai.setWidgetState({ board: summary.board })).catch(() => {});
  }
}

/**
 * Show a tool result. A new result from the model starts the live
 * updates again; `again` redraws (an update, a new language or theme).
 */
function render(result, again = false, fromControls = false) {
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
    }
    updateControls(data, fromControls);
    startLive();
  }
  const page = topPage();
  // A redraw (every 30 s on a live board) keeps the chips where the reader scrolled them.
  const chipsScroll = app.querySelector(".chips")?.scrollLeft;
  app.replaceChildren();
  // The model passes the user's language; it wins over the app's setting.
  if (data?.view_language) {
    setLanguage(data.view_language);
  }
  if (page && page.kind !== "board") {
    app.append(...(page.kind === "trip" ? tripPage(page) : linePage(page)));
    tellModel(page.data, true);
  } else if (result?.isError || !data || data.error) {
    const text =
      (result?.content ?? []).map((block) => block.text ?? "").join("\n") ||
      data?.error ||
      words.noData;
    app.append(el("p", "empty", text));
  } else {
    app.append(...(page ? [backButton()] : []), ...renderData(data));
    // A redraw from the model's own result tells it nothing new.
    tellModel(data, again || fromControls);
    document.title = app.querySelector("h1")?.textContent || document.title;
    const chips = app.querySelector(".chips");
    if (chips) {
      showChips({ row: chips, scrollLeft: fromControls ? undefined : chipsScroll });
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
    (same ?? similar)?.focus();
  }
  reportSize();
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
    render(lastResult, true);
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
    render(message.params);
  } else if (message.method === "ui/notifications/host-context-changed") {
    applyContext(message.params);
    reportSize();
  } else if (message.method === "ui/notifications/tool-cancelled") {
    app.replaceChildren(el("p", "empty", words.cancelledView));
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
      render(lastResult, true);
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
    render(lastResult, true);
  }
});
setInterval(() => {
  const clock = app.querySelector(".sign .clock");
  if (clock) {
    clock.textContent = clockNow(resultData(lastResult));
  }
}, CLOCK_MS);

if (window.openai && window.openai.toolOutput) {
  canCallTools = typeof window.openai.callTool === "function";
  display.modes = window.openai.requestDisplayMode ? ["inline", "fullscreen"] : [];
  // The host says so when the reader opens or closes the full screen with its own buttons.
  window.addEventListener("openai:set_globals", (event) =>
    setMode(event.detail?.globals?.displayMode),
  );
  setMode(window.openai.displayMode);
  render({ structuredContent: window.openai.toolOutput });
} else if (window.parent !== window) {
  request("ui/initialize", {
    appInfo: { name: "israel-transit-view", version: "1.0.0" },
    appCapabilities: { availableDisplayModes: ["inline", "fullscreen"] },
    protocolVersion: "2026-01-26",
  })
    .then((result) => {
      canCallTools = Boolean(result?.hostCapabilities?.serverTools);
      hostCapabilities = result?.hostCapabilities ?? {};
      applyContext(result?.hostContext);
      post({ method: "ui/notifications/initialized", params: {} });
    })
    .catch(() => {
      app.replaceChildren(el("p", "empty", words.needsHost));
    });
} else {
  app.replaceChildren(el("p", "empty", words.needsHost));
}
