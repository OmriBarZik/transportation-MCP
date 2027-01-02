/** What a token is for. All but `colour` are also how its name starts. */
export type TokenKind = "colour" | "space" | "type" | "corner" | "edge" | "line" | "weight" | "tap";

/** One token of `tokens.css`: a length in pixels at the normal text size, a colour (or one for each theme), or a number. */
export type Token = {
  name: string;
  kind: TokenKind;
  /** As it is written. */
  value: string;
  pixels?: number;
  colours: string[];
};

export type NearestProps = { kind: TokenKind; pixels: number };

export type LengthProps = { value: number; unit: string };
