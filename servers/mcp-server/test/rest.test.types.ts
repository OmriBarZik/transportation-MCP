import type { ProviderRests } from "../src/util/rest.ts";

export type Clock = { now: number };

export type RestingProps = { rests: ProviderRests; service: string };
