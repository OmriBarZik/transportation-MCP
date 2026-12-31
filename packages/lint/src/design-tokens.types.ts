/** What a token is for. `space`, `type`, `corner` and `edge` are also how its name starts. */
export type TokenKind = "colour" | "space" | "type" | "corner" | "edge";

/** One token of `tokens.css`: a length in pixels at the normal text size, or a colour (or one for each theme). */
export type Token = {
  name: string;
  kind: TokenKind;
  pixels?: number;
  colours: string[];
};

export type NearestProps = { kind: TokenKind; pixels: number };

export type LengthProps = { value: number; unit: string };
