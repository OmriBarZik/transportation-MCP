export type CommandProps = { name: string; script: string };

export type RunResult = { code: number; output: string };

export type Received = { path: string; authorization: string | null; body: string };

export type Gauge = {
  name: string;
  unit: string;
  gauge: { dataPoints: { attributes: unknown[]; asDouble: number }[] };
};
