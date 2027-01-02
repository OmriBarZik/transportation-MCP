export type RouteWalkProps = {
  /** How long, and how much of it is walking: "Change: 5 min, 2 of them walking". */
  says?: string;
  /** There is a walk, so there is a drawing of one. */
  foot?: boolean;
  /** What may go wrong: a change with no time to spare, or one that is missed. */
  warning?: string;
};
