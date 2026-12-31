/** A font file the website serves, with the hash that is part of its address. */
export type FontAsset = { body: Uint8Array<ArrayBuffer>; hash: string };

/** One `@font-face` rule: the family, its weight, the file and the characters it covers. */
export type FontFace = { family: string; weight: number; file: string; range: string };

/** A font of the device, resized to take the room of one of ours. `--display` and `--body` name it "<family> <from>". */
export type FallbackFace = {
  family: "Karantina" | "Miriam";
  from: "Arial" | "Roboto";
  weight: number;
  range: string;
  /** The device font's names: its full name, or its PostScript name. */
  local: readonly string[];
  /** Our font's width over the device's. */
  size: number;
};

export type FallbackCssProps = FallbackFace;

export type FontFaceCssProps = {
  /** The website's origin (`https://…`), or "" for the website's own stylesheet. */
  origin: string;
  fonts: ReadonlyMap<string, FontAsset>;
};
