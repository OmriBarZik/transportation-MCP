import type { StopVisit } from "../src/sources/realtime.types.ts";
import type { ArrivalTrust } from "../src/trust.types.ts";

export type TrustCase = {
  name: string;
  visit: Partial<StopVisit>;
  estimated: boolean;
  trust: ArrivalTrust;
};

export type AgeCase = { name: string; recordedAt?: Date; seconds: number };
