import type { UpstreamCall } from "@transit/metrics";

/** Calls recorded so far, merged by target and result (a Worker sends these to the server). */
export type UpstreamTally = UpstreamCall[];
