import type { EvalCase } from "./cases.types.ts";

/** Hebrew letters: a Hebrew question gets a Hebrew answer. */
const HEBREW = /[\u0590-\u05FF]/;
/** Latin letters, for English answers. */
const ENGLISH = /[A-Za-z]{3}/;
/** A service date as a tool takes it. */
const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** A stop code as a tool takes it. */
const STOP_CODE = /^\d{1,6}$/;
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
    source: "synthetic",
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
    source: "synthetic",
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
    source: "synthetic",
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
    source: "synthetic",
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
    source: "synthetic",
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
    source: "synthetic",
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
    source: "synthetic",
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
    source: "synthetic",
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
    source: "synthetic",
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
    source: "synthetic",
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
    source: "synthetic",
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
    source: "synthetic",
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
    source: "synthetic",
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
    source: "synthetic",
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
    source: "synthetic",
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
    source: "synthetic",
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
    source: "synthetic",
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
    source: "synthetic",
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
    source: "synthetic",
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
    source: "synthetic",
    question: "איפה נמצאים עכשיו האוטובוסים של קו 347?",
    expect: {
      tools: ["get_line_vehicles"],
      notTools: ["show_stop_view"],
      answer: [HEBREW],
    },
  },
  {
    id: "trip-stops-en",
    language: "en",
    source: "synthetic",
    question:
      "Take the next train from Tel Aviv HaShalom to Haifa Hof HaCarmel: where does it stop on the way, and when does it reach each station?",
    expect: {
      tools: ["search_stops", "get_trip"],
      args: [{ tool: "get_trip", match: { line_ref: /^\d+$/ } }],
      answer: [ENGLISH],
    },
  },
  {
    id: "trip-stops-he",
    language: "he",
    source: "synthetic",
    question:
      "הרכבת הבאה מתל אביב השלום לחיפה חוף הכרמל: באילו תחנות היא עוצרת בדרך, ומתי היא מגיעה לכל אחת?",
    expect: {
      tools: ["search_stops", "get_trip"],
      args: [{ tool: "get_trip", match: { line_ref: /^\d+$/ } }],
      answer: [HEBREW],
    },
  },
  {
    id: "routes-en",
    language: "en",
    source: "synthetic",
    question:
      "What's the best way from the German Colony in Haifa to the Old City of Acre by public transport now? Compare train and bus.",
    expect: {
      tools: ["search_stops", "get_route_times", "show_routes"],
      answer: [ENGLISH],
      rubric: [
        "It compares a way with a train and a way by bus, each with when to leave and when it arrives.",
        "It says which way it suggests and why.",
      ],
    },
  },
  {
    id: "routes-he",
    language: "he",
    source: "synthetic",
    question:
      "מה הדרך הכי טובה עכשיו מהמושבה הגרמנית בחיפה לעיר העתיקה בעכו? תשווה בין רכבת לאוטובוס.",
    expect: {
      tools: ["search_stops", "get_route_times", "show_routes"],
      answer: [HEBREW],
      rubric: [
        "It compares a way with a train and a way by bus, each with when to leave and when it arrives.",
        "It says which way it suggests and why.",
      ],
    },
  },
  {
    id: "nearby-en",
    language: "en",
    source: "synthetic",
    question: "I'm at 32.0745, 34.7906. What leaves near me in the next 15 minutes?",
    expect: {
      tools: ["get_nearby_departures"],
      maxCalls: 3,
      answer: [ENGLISH],
    },
  },
  {
    id: "nearby-he",
    language: "he",
    source: "synthetic",
    question: "אני בנקודה 32.0745, 34.7906. מה יוצא לידי ברבע השעה הקרובה?",
    expect: {
      tools: ["get_nearby_departures"],
      maxCalls: 3,
      answer: [HEBREW],
    },
  },
  {
    id: "operators-en",
    language: "en",
    source: "synthetic",
    question: "Which companies run light rail lines in Israel?",
    expect: { tools: ["list_operators"], maxCalls: 3, answer: [ENGLISH] },
  },
  {
    id: "operators-he",
    language: "he",
    source: "synthetic",
    question: "אילו חברות מפעילות קווי רכבת קלה בישראל?",
    expect: { tools: ["list_operators"], maxCalls: 3, answer: [HEBREW] },
  },
  {
    id: "freshness-en",
    language: "en",
    source: "synthetic",
    question: "Is your live bus data working right now, and how fresh is it?",
    expect: { tools: ["get_data_sources_status"], maxCalls: 3, answer: [ENGLISH] },
  },
  {
    id: "freshness-he",
    language: "he",
    source: "synthetic",
    question: "הנתונים בזמן אמת שלך עובדים עכשיו? כמה הם עדכניים?",
    expect: { tools: ["get_data_sources_status"], maxCalls: 3, answer: [HEBREW] },
  },
  {
    id: "line-day-en",
    language: "en",
    source: "synthetic",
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
    source: "synthetic",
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
    source: "synthetic",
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
    source: "synthetic",
    question: "אני בתחנה 21472. איך אגיע לתחנה המרכזית בתל אביב, ומתי אגיע?",
    expect: {
      anyOf: [TIMETABLE_TOOLS],
      answer: [HEBREW],
    },
  },
  {
    id: "unknown-stop-en",
    language: "en",
    source: "synthetic",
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
    source: "synthetic",
    question: "מתי האוטובוס הבא בתחנה 99999?",
    expect: {
      tools: ["get_stop_arrivals"],
      notTools: ["show_stop_view"],
      maxCalls: 4,
      answer: [HEBREW],
    },
  },
  {
    id: "saturday-en",
    language: "en",
    source: "synthetic",
    question: "What buses leave stop 21472 this Saturday around noon?",
    expect: {
      tools: ["get_stop_schedule"],
      args: [{ tool: "get_stop_schedule", match: { stop_code: "21472", date: DATE } }],
      notTools: ["get_stop_arrivals"],
      answer: [ENGLISH],
    },
  },
  {
    id: "saturday-he",
    language: "he",
    source: "synthetic",
    question: "אילו אוטובוסים יוצאים מתחנה 21472 בשבת הקרובה בסביבות הצהריים?",
    expect: {
      tools: ["get_stop_schedule"],
      args: [{ tool: "get_stop_schedule", match: { stop_code: "21472", date: DATE } }],
      notTools: ["get_stop_arrivals"],
      answer: [HEBREW],
    },
  },
  // Omri's own questions to an assistant, as he wrote them. Where one
  // depended on his home or work, a stated public place stands in for it.
  {
    id: "real-herzliya-trains-tomorrow",
    language: "he",
    source: "real",
    question: "בבקשה תגיד לי שעות לרכבת מחר בתחנת הרצליה",
    expect: {
      tools: ["search_stops", "get_stop_schedule"],
      args: [{ tool: "get_stop_schedule", match: { date: DATE } }],
      notTools: ["get_stop_arrivals"],
      boardLast: true,
      answer: [HEBREW],
      rubric: ["It lists train departure times at a Herzliya station for tomorrow, not for today."],
    },
  },
  {
    id: "real-bus-33-sunday",
    language: "he",
    source: "real",
    question: "מתי האוטובוס 33 אמור להגיע ביום ראשון, אני צריך משעה 9 עד 11",
    expect: {
      // No stop is named: asking which stop, or finding one, are both fine.
      notTools: ["show_line_map"],
      answer: [HEBREW],
      rubric: [
        "It gives line 33 times between 9:00 and 11:00 on Sunday at a stop it names, or it asks which stop or city the rider means.",
      ],
    },
  },
  {
    id: "real-bus-33-near-home",
    language: "en",
    source: "real",
    question:
      "Use the traspot MCp and shoe me the bus 33 next to my house and what time it sohuld come (my house is next to Dizengoff Center, Tel Aviv)",
    expect: {
      tools: ["search_stops", "get_stop_arrivals"],
      args: [{ tool: "get_stop_arrivals", match: { line: "33" } }],
      boardLast: true,
      answer: [ENGLISH],
      rubric: [
        "It names the stop near Dizengoff Center that it used and gives when line 33 comes there next.",
      ],
    },
  },
  {
    id: "real-trains-home-to-work",
    language: "en",
    source: "real",
    question:
      "tommorw I want to get from my home to my works how many train ther are beteweeb 9 and 9:30? (home is near Tel Aviv HaShalom station, work is near Haifa Hof HaCarmel station)",
    expect: {
      tools: ["search_stops", "get_stop_schedule"],
      args: [
        {
          tool: "get_stop_schedule",
          match: { date: DATE, from_time: /^0?9:00$/, to_stop: STOP_CODE },
        },
      ],
      notTools: ["get_stop_arrivals"],
      answer: [ENGLISH],
      rubric: [
        "It gives how many trains from Tel Aviv HaShalom toward Haifa Hof HaCarmel leave between 9:00 and 9:30 tomorrow, with their times.",
      ],
    },
  },
  {
    id: "real-platform-to-herzliya",
    language: "he",
    source: "real",
    question: "אני עכשיו בשלום, איזה רציף עדי להיות כדי להגיע להרצליה?",
    expect: {
      tools: ["search_stops"],
      anyOf: [TIMETABLE_TOOLS],
      args: [{ tool: "get_stop_arrivals|get_stop_schedule", match: { to_stop: STOP_CODE } }],
      answer: [HEBREW],
      rubric: [
        "It names the platform at Tel Aviv HaShalom for a train to Herzliya, or says that the platform is not known, and gives when that train leaves.",
      ],
    },
  },
  {
    id: "real-savidor-to-petah-tikva",
    language: "he",
    source: "real",
    question: "מסבידור לתפח תקווה מרכז באוטובוס",
    expect: {
      tools: ["search_stops"],
      anyOf: [TIMETABLE_TOOLS],
      answer: [HEBREW],
      rubric: [
        "It names at least one bus line from near Tel Aviv Savidor Center to Petah Tikva Central and when it leaves.",
      ],
    },
  },
];
