/** The name of a file in `src/icons`. */
export type IconName =
  | "back"
  | "bus"
  | "down"
  | "enlarge"
  | "forward"
  | "shrink"
  | "taxi"
  | "train"
  | "walk"
  | "warning";

export type IconProps = {
  /** The name of its file in `src/icons`. */
  name: IconName;
  /** Leave it out for the usual size. Small is for one among words or numbers. */
  size?: "small";
};
