import { planTrip } from "./plan-trip.ts";
import { whenIsMyBus } from "./when-is-my-bus.ts";
import type { TransitPrompt } from "./prompt.types.ts";

/** Every prompt, in the order clients list them. */
export const PROMPTS: readonly TransitPrompt[] = [whenIsMyBus, planTrip];
