export type EmptyNoteProps = {
  /** Why there is nothing: "No trips in the next hour." */
  why?: string;
  /** What comes next: "The next one by the timetable: 14:00." */
  next?: string;
  /** What each button does. The first is the likeliest. */
  actions?: readonly string[];
  /** With no frame, where it is the only thing under a board's top. */
  plain?: boolean;
};
