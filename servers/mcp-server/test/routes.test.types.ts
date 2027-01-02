import type { RideNow, WayRun } from "../src/routes.types.ts";

/** One planned ride: when it leaves and gets there, "HH:MM", and the name of its run. */
export type RideProps = { leaves: string; arrives: string; run?: number };

/** A way in a test: a walk, a first line, a walk, and a second line (none for a way with one ride). */
export type PlanProps = {
  walk?: number;
  first: RideProps[];
  change?: number;
  second?: RideProps[];
  walkAfter?: number;
};

/** What the vehicles say, by the name of the run. */
export type Known = Record<number, { late?: number; cancelled?: boolean }>;

export type RunsProps = {
  plan: PlanProps;
  from?: string;
  known?: Known;
  count?: number;
  /** The first ride's departure that the rider took. */
  taken?: string;
};

/** One departure, as a rider would say it. */
export type Said = {
  leaves: string;
  arrives: string;
  status: WayRun["status"];
};

export type ChangeCase = {
  name: string;
  known: Known;
  says: Said & { spare: number; instead?: string };
};

export type StartCase = {
  name: string;
  now: string;
  departAfter?: string;
  date?: string;
  starts: string;
};

export type RideNowCase = {
  name: string;
  visit?: { expected?: string; aimed?: string; status?: string; fromTimetable?: boolean };
  seen?: { lat: number; at: string };
  says: Partial<RideNow>;
};
