/** Normalise Hebrew/English text for fuzzy matching (case, quotes, punctuation, spaces). */
export function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/["'`׳״’‘“”]/g, "")
    .replace(/[-/\\,.()_:;|]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Split text into normalised words. */
export function tokens(text: string): string[] {
  return normalize(text).split(" ").filter(Boolean);
}
