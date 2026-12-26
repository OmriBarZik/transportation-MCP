import type { EvalCase } from "./cases.types.ts";

/** Hebrew letters: a Hebrew question gets a Hebrew answer. */
const HEBREW = /[\u0590-\u05FF]/;
/** Latin letters, for English answers. */
const ENGLISH = /[A-Za-z]{3}/;
/** The two tools that say when something comes to a stop, live or planned. */
const TIMETABLE_TOOLS = ["get_stop_arrivals", "get_stop_schedule"];

/**
 * Rider questions that test how a model uses the tools (and, with --skill,
 * the agent skill). Checks are about tools, arguments and the answer's
 * language, never about live times, so a case passes on any day.
 * Stop 21472 is Azrieli Mall / Begin Road; 28627 is the Tel Aviv central
 * station; 17038 is Tel Aviv Savidor Center rail station.
 */
export const EVAL_CASES: readonly EvalCase[] = [
  {
    id: "live-line-en",
    language: "en",
    question: "When does the next 347 come to stop 21472?",
    expect: {
      tools: ["get_stop_arrivals"],
      args: [{ tool: "get_stop_arrivals", match: { stop_code: "21472", line: "347" } }],
      boardLast: true,
      answer: [ENGLISH],
    },
  },
  {
    id: "live-line-he",
    language: "he",
    question: "מתי מגיע קו 347 לתחנה 21472?",
    expect: {
      tools: ["get_stop_arrivals"],
      args: [{ tool: "get_stop_arrivals", match: { stop_code: "21472", line: "347" } }],
      boardLast: true,
      answer: [HEBREW],
    },
  },
  {
    id: "live-all-en",
    language: "en",
    question: "What's coming to stop 21472 in the next 20 minutes?",
    expect: {
      tools: ["get_stop_arrivals"],
      args: [{ tool: "get_stop_arrivals", match: { stop_code: "21472" } }],
      boardLast: true,
      answer: [ENGLISH],
    },
  },
  {
    id: "live-all-he",
    language: "he",
    question: "מה מגיע לתחנה 21472 ב־20 הדקות הקרובות?",
    expect: {
      tools: ["get_stop_arrivals"],
      args: [{ tool: "get_stop_arrivals", match: { stop_code: "21472" } }],
      boardLast: true,
      answer: [HEBREW],
    },
  },
  {
    id: "stop-by-name-en",
    language: "en",
    question: "When is the next bus from the Azrieli Mall stop on Begin Road in Tel Aviv?",
    expect: {
      tools: ["search_stops", "get_stop_arrivals"],
      boardLast: true,
      answer: [ENGLISH],
    },
  },
  {
    id: "stop-by-name-he",
    language: "he",
    question: "מתי האוטובוס הבא מהתחנה של קניון עזריאלי בדרך בגין בתל אביב?",
    expect: {
      tools: ["search_stops", "get_stop_arrivals"],
      boardLast: true,
      answer: [HEBREW],
    },
  },
  {
    id: "to-stop-en",
    language: "en",
    question: "From stop 21472, does anything go to stop 28627 soon, and when would I get there?",
    expect: {
      anyOf: [TIMETABLE_TOOLS],
      args: [
        {
          tool: "get_stop_arrivals|get_stop_schedule",
          match: { stop_code: "21472", to_stop: "28627" },
        },
      ],
      notTools: ["get_line_stops"],
      answer: [ENGLISH],
    },
  },
  {
    id: "to-stop-he",
    language: "he",
    question: "יש משהו שיוצא מתחנה 21472 ומגיע לתחנה 28627 בקרוב? מתי אגיע?",
    expect: {
      anyOf: [TIMETABLE_TOOLS],
      args: [
        {
          tool: "get_stop_arrivals|get_stop_schedule",
          match: { stop_code: "21472", to_stop: "28627" },
        },
      ],
      notTools: ["get_line_stops"],
      answer: [HEBREW],
    },
  },
  {
    id: "planned-tomorrow-en",
    language: "en",
    question:
      "What trains leave Tel Aviv Savidor Center (stop 17038) tomorrow between 8 and 9 in the morning?",
    expect: {
      tools: ["get_stop_schedule"],
      args: [{ tool: "get_stop_schedule", match: { stop_code: "17038", from_time: /^0?8:00$/ } }],
      notTools: ["get_stop_arrivals"],
      boardLast: true,
      answer: [ENGLISH],
    },
  },
  {
    id: "planned-tomorrow-he",
    language: "he",
    question: "אילו רכבות יוצאות מתל אביב סבידור מרכז (תחנה 17038) מחר בין 8 ל־9 בבוקר?",
    expect: {
      tools: ["get_stop_schedule"],
      args: [{ tool: "get_stop_schedule", match: { stop_code: "17038", from_time: /^0?8:00$/ } }],
      notTools: ["get_stop_arrivals"],
      boardLast: true,
      answer: [HEBREW],
    },
  },
  {
    id: "line-map-en",
    language: "en",
    question: "Show me the route of line 347 on a map.",
    expect: {
      tools: ["show_line_map"],
      anyOf: [["search_lines", "get_stop_lines"]],
      notTools: ["show_stop_view"],
      answer: [ENGLISH],
    },
  },
  {
    id: "line-map-he",
    language: "he",
    question: "תראה לי על מפה את המסלול של קו 347.",
    expect: {
      tools: ["show_line_map"],
      anyOf: [["search_lines", "get_stop_lines"]],
      notTools: ["show_stop_view"],
      answer: [HEBREW],
    },
  },
  {
    id: "line-stops-en",
    language: "en",
    question: "Which stops does line 347 to the Tel Aviv central station pass through?",
    expect: {
      tools: ["search_lines", "get_line_stops"],
      notTools: ["show_line_map", "show_stop_view"],
      answer: [ENGLISH],
    },
  },
  {
    id: "line-stops-he",
    language: "he",
    question: "באילו תחנות עובר קו 347 לתחנה המרכזית בתל אביב?",
    expect: {
      tools: ["search_lines", "get_line_stops"],
      notTools: ["show_line_map", "show_stop_view"],
      answer: [HEBREW],
    },
  },
  {
    id: "find-stops-en",
    language: "en",
    question: "Which bus stops are near Dizengoff Center in Tel Aviv?",
    expect: {
      tools: ["search_stops"],
      notTools: ["show_stop_view", "show_line_map"],
      answer: [ENGLISH],
    },
  },
  {
    id: "find-stops-he",
    language: "he",
    question: "אילו תחנות אוטובוס יש ליד דיזנגוף סנטר בתל אביב?",
    expect: {
      tools: ["search_stops"],
      notTools: ["show_stop_view", "show_line_map"],
      answer: [HEBREW],
    },
  },
  {
    id: "stop-lines-en",
    language: "en",
    question: "Which lines stop at stop 21472?",
    expect: {
      anyOf: [["get_stop_lines", "get_stop"]],
      notTools: ["show_stop_view"],
      answer: [ENGLISH],
    },
  },
  {
    id: "stop-lines-he",
    language: "he",
    question: "אילו קווים עוצרים בתחנה 21472?",
    expect: {
      anyOf: [["get_stop_lines", "get_stop"]],
      notTools: ["show_stop_view"],
      answer: [HEBREW],
    },
  },
  {
    id: "vehicles-en",
    language: "en",
    question: "Where are the buses of line 347 right now?",
    expect: {
      tools: ["get_line_vehicles"],
      notTools: ["show_stop_view"],
      answer: [ENGLISH],
    },
  },
  {
    id: "vehicles-he",
    language: "he",
    question: "איפה נמצאים עכשיו האוטובוסים של קו 347?",
    expect: {
      tools: ["get_line_vehicles"],
      notTools: ["show_stop_view"],
      answer: [HEBREW],
    },
  },
  {
    id: "operators-en",
    language: "en",
    question: "Which companies run light rail lines in Israel?",
    expect: { tools: ["list_operators"], maxCalls: 3, answer: [ENGLISH] },
  },
  {
    id: "operators-he",
    language: "he",
    question: "אילו חברות מפעילות קווי רכבת קלה בישראל?",
    expect: { tools: ["list_operators"], maxCalls: 3, answer: [HEBREW] },
  },
  {
    id: "freshness-en",
    language: "en",
    question: "Is your live bus data working right now, and how fresh is it?",
    expect: { tools: ["get_data_sources_status"], maxCalls: 3, answer: [ENGLISH] },
  },
  {
    id: "freshness-he",
    language: "he",
    question: "הנתונים בזמן אמת שלך עובדים עכשיו? כמה הם עדכניים?",
    expect: { tools: ["get_data_sources_status"], maxCalls: 3, answer: [HEBREW] },
  },
  {
    id: "line-day-en",
    language: "en",
    question: "When does the first 347 of the day leave from its first stop next Sunday?",
    expect: {
      anyOf: [
        ["get_line_schedule", "get_stop_schedule"],
        ["search_lines", "get_stop_lines"],
      ],
      answer: [ENGLISH],
    },
  },
  {
    id: "line-day-he",
    language: "he",
    question: "מתי יוצא ה־347 הראשון של היום מהתחנה הראשונה שלו ביום ראשון הבא?",
    expect: {
      anyOf: [
        ["get_line_schedule", "get_stop_schedule"],
        ["search_lines", "get_stop_lines"],
      ],
      answer: [HEBREW],
    },
  },
  {
    id: "trip-en",
    language: "en",
    question:
      "I'm at stop 21472. How do I get to the Tel Aviv central station, and when would I arrive?",
    expect: {
      anyOf: [TIMETABLE_TOOLS],
      answer: [ENGLISH],
    },
  },
  {
    id: "trip-he",
    language: "he",
    question: "אני בתחנה 21472. איך אגיע לתחנה המרכזית בתל אביב, ומתי אגיע?",
    expect: {
      anyOf: [TIMETABLE_TOOLS],
      answer: [HEBREW],
    },
  },
  {
    id: "unknown-stop-en",
    language: "en",
    question: "When is the next bus at stop 99999?",
    expect: {
      tools: ["get_stop_arrivals"],
      notTools: ["show_stop_view"],
      maxCalls: 4,
      answer: [ENGLISH],
    },
  },
  {
    id: "unknown-stop-he",
    language: "he",
    question: "מתי האוטובוס הבא בתחנה 99999?",
    expect: {
      tools: ["get_stop_arrivals"],
      notTools: ["show_stop_view"],
      maxCalls: 4,
      answer: [HEBREW],
    },
  },
];
