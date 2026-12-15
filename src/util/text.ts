/** Normalise Hebrew/English text for fuzzy matching. */
export function normalize(s: string): string {
  return s
    .toLowerCase()
    .replace(/["'`׳״’‘“”]/g, "")
    .replace(/[\-\/\\,.()_:;|]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function tokens(s: string): string[] {
  return normalize(s).split(" ").filter(Boolean);
}
