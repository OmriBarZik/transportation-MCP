import type { Words } from "./words.types.ts";

/** The example words of the stories, in the two languages the pages have. */
export const WORDS: Record<"he" | "en", Words> = {
  he: {
    now: "עכשיו",
    hour: "שעה",
    parts: {
      line: "קו",
      inMinutes: "דק׳",
      minutes: "דקות",
      scheduledFor: "מתוכנן ל־",
      expectedAt: "צפוי ב־",
    },
    destination: "תל אביב, תחנה מרכזית",
    longDestination: "באר שבע, אוניברסיטת בן גוריון, שער רגר",
    operator: "אגד",
    aging: "לפני 3 דק׳",
    old: "ישן, לא לסמוך",
    cancelled: "בוטל",
    headline: "מתי האוטובוס מגיע?",
    start: "להוסיף ל־Claude",
    showAll: "הצג הכל (12)",
    allLines: "כל הקווים",
    text: "קו 5 יוצא מהתחנה בעוד 7 דקות, ב־17:07.",
  },
  en: {
    now: "now",
    hour: "1 hour",
    parts: {
      line: "Line",
      inMinutes: "min",
      minutes: "minutes",
      scheduledFor: "scheduled for",
      expectedAt: "expected at",
    },
    destination: "Tel Aviv, Central Station",
    longDestination: "Be'er Sheva, Ben-Gurion University, Rager Gate",
    operator: "Egged",
    aging: "3 min old",
    old: "Old, don't rely on it",
    cancelled: "Cancelled",
    headline: "When does the bus come?",
    start: "Add to Claude",
    showAll: "Show all (12)",
    allLines: "All lines",
    text: "Line 5 leaves the stop in 7 minutes, at 17:07.",
  },
};
