/** A font file the website serves, with the hash that is part of its address. */
export type FontAsset = { body: Uint8Array<ArrayBuffer>; hash: string };

/** One `@font-face` rule: the family, its weight, the file and the characters it covers. */
export type FontFace = { family: string; weight: number; file: string; range: string };

export type FontFaceCssProps = {
  /** The website's origin (`https://…`), or "" for the website's own stylesheet. */
  origin: string;
  fonts: ReadonlyMap<string, FontAsset>;
};
