/** One picture: a story in all four looks (Hebrew and English, light and dark), at one width. */
export type Picture = { story: string; size: "phone" | "wide"; width: number; file: string };

export type TakeProps = { view: Bun.WebView; origin: string; picture: Picture };

export type CompareProps = { view: Bun.WebView; approved: Uint8Array; taken: Uint8Array };

/** What a picture shows against the approved one. */
export type Verdict = {
  file: string;
  /** Empty when it looks the same. */
  problem: string;
};

export type CheckProps = TakeProps & { isUpdate: boolean };

export type CheckLeftoversProps = { expected: ReadonlySet<string>; isUpdate: boolean };
