import type { TransitService } from "../../src/service.ts";
import type { GtfsStatic } from "../../src/sources/gtfs-static.ts";
import type { GtfsTimetable } from "../../src/sources/gtfs-timetable.ts";
import type { Outside } from "./outside.ts";

/** The server's timetable data, read from the mocked feed. */
export type FeedSources = { gtfs: GtfsStatic; timetable: GtfsTimetable };

export type AnswerMcpProps = { service: TransitService; request: Request };

/** How the chat app is set up, and the tool whose result it shows. */
export type OpenChatProps = {
  outside: Outside;
  /** The tool the model called, and its arguments. */
  tool: "show_stop_view" | "show_line_map" | "show_routes";
  args: Record<string, unknown>;
  /** The app's own language. */
  locale?: "en" | "he";
  width?: number;
  height?: number;
  /** The ways the app can show a view. */
  displayModes?: ("inline" | "fullscreen")[];
};

/** Something on the page a person can press, by what a screen reader calls it. */
export type FindProps = {
  role: "button" | "link" | "image" | "heading";
  /** Its whole name, or a pattern in it. */
  name: string | RegExp;
};

export type PressProps = Omit<FindProps, "role"> & Partial<Pick<FindProps, "role">>;

/** A shape on the line's map: which of those the selector finds, from the end when negative. */
export type PressShapeProps = { selector: string; index: number };

export type CdpProps = { method: string; params?: Record<string, unknown> };

export type WaitUntilProps = {
  /** Said in the error when it never comes. */
  what: string;
  check: () => Promise<boolean>;
};

export type ChatAppProps = { page: Bun.WebView; outside: Outside };
