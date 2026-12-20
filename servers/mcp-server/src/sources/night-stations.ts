/**
 * Train stations that close at night (and some other quiet hours) while a
 * nearby station stays open for the night line, by stop_code: closed station →
 * the open one to suggest. Kept by hand; a suggestion is shown only when the
 * open station really has trains in the asked window.
 */
export const NIGHT_ALTERNATIVES: Readonly<Record<string, string>> = {
  // Tel Aviv HaShalom, University and HaHagana → Tel Aviv Savidor Center.
  "17046": "17038",
  "17036": "17038",
  "17104": "17038",
  // Haifa Bat Galim, HaMifratz Central and Hutzot HaMifratz → Haifa Center HaShmona.
  "17018": "17016",
  "17008": "17016",
  "17010": "17016",
  // Netanya Sapir → Netanya.
  "17114": "17030",
  // Pa'ate Modi'in → Modi'in Center.
  "17000": "17002",
};
