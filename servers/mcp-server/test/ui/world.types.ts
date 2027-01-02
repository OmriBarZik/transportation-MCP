/** A stop of the made-up city. */
export type CityStop = { id: string; code: string; name: string; nameEn: string; lat: number };

/** A line of the made-up city: its stops by index in `STOPS`, three minutes apart. */
export type CityLine = {
  ref: string;
  number: string;
  operator: string;
  /** GTFS's number for its kind: 8 is a share taxi, and without one it is a bus. */
  routeType?: number;
  stops: number[];
  /** First and last departure from its first stop, in minutes since midnight, and the minutes between two. */
  runs: { first: number; last: number; every: number };
};

/** A bus as Stride last saw it: half way to the stop after `leftStop`, this many minutes late. */
export type BusProps = {
  line: CityLine;
  /** Departure from the first stop, "HH:MM". */
  start: string;
  /** Index, among the line's stops, of the stop it last left. */
  leftStop: number;
  late: number;
};

export type ArrivalProps = {
  line: CityLine;
  /** When it reaches the stop, "HH:MM". */
  eta: string;
};

export type CurlbusAnswerProps = { stopCode: string; arrivals: ArrivalProps[] };
