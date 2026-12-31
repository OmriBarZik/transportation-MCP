export type EmptyNoteProps = {
  /** Why there is nothing: "No trips in the next hour." */
  why?: string;
  /** What comes next: "The next one by the timetable: 14:00." */
  next?: string;
  /** What each button does. The first is the likeliest. */
  actions?: readonly string[];
};
