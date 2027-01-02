export type BoardHeadProps = {
  /** The stop's name. With no number in it, it is set large, in Karantina. */
  name?: string;
  /** A few words under or beside it: the stop's number, and where the board looks. */
  about?: string;
  /** The stop is what the whole screen is about: its name is larger, and the small words go under it. */
  large?: boolean;
};
