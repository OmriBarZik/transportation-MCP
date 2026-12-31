import type { PickedCardProps } from "../../molecules/PickedCard/picked-card.types.ts";

export type LineMapProps = {
  /** What the drawing is, for whoever can't see it. The stops themselves are in the list under the map. */
  label?: string;
  /** The size it is drawn at, as an SVG has it: "0 0 390 300". */
  viewBox?: string;
  /** What was pressed on it, in place of the hint. */
  picked?: PickedCardProps;
  /** The address of the same place on OpenStreetMap's own site. */
  place?: string;
  words?: LineMapWords;
};

/** The words under the map, in the reader's language. */
export type LineMapWords = {
  /** What can be pressed: "Tap a vehicle or a stop." */
  tapMap: string;
  /** The link to the same place outside: "Open in OpenStreetMap". */
  openMap: string;
};
