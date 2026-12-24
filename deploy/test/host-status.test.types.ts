export type CommandProps = { name: string; script: string };

export type RunResult = { code: number; output: string };

export type Received = { path: string; authorization: string | null; body: string };

export type Point = {
  attributes: { key: string; value: { stringValue?: string } }[];
  asDouble: number;
  startTimeUnixNano?: string;
};

/** A gauge or a counter (`sum`) of the body. */
export type Gauge = {
  name: string;
  unit: string;
  gauge?: { dataPoints: Point[] };
  sum?: { isMonotonic: boolean; dataPoints: Point[] };
};
