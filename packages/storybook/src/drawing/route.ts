import type { RouteCardProps } from "@transit/brand/organisms/RouteCard/route-card.types.ts";
import type { RouteTicketProps } from "@transit/brand/molecules/RouteTicket/route-ticket.types.ts";
import type { Words } from "./words.types.ts";

/** A train and then a bus, with a walk before, between and after them. */
export function trainAndBus(words: Words): NonNullable<RouteTicketProps["parts"]> {
  const { route } = words.view;
  return [
    { walk: 9, says: route.walk },
    { mode: "rail", kind: route.train, minutes: 24 },
    { walk: 2, says: route.walk },
    { mode: "bus", kind: route.bus, number: 2, minutes: 7 },
    { walk: 2, says: route.walk },
  ];
}

/** Two buses, with a change at the same stop. */
export function twoBuses(words: Words): NonNullable<RouteTicketProps["parts"]> {
  const { route } = words.view;
  return [
    { mode: "bus", kind: route.bus, number: 16, minutes: 12 },
    { walk: 2, says: route.walk },
    { mode: "bus", kind: route.bus, number: 271, minutes: 46 },
  ];
}

/** Three ways to get there: the pick, one with nothing over it, and one whose change is missed. */
export function exampleWays(words: Words): RouteCardProps[] {
  const { route } = words.view;
  return [
    {
      pick: route.pick,
      times: { leaves: "17:13", leavesAge: "live", arrives: "18:00" },
      total: route.total,
      parts: trainAndBus(words),
      facts: route.facts,
      merit: route.first,
      reason: route.reason,
      later: route.later,
    },
    {
      times: { leaves: "17:08", leavesAge: "aging", arrives: "18:10", arrivesAge: "aging" },
      total: route.total,
      parts: twoBuses(words),
      facts: route.facts,
      cancelled: route.cancelled,
      later: route.later,
    },
    {
      times: { leaves: "17:20", leavesAge: "old", arrives: "18:15" },
      total: route.total,
      parts: trainAndBus(words),
      facts: route.facts,
      warning: route.missed,
    },
  ];
}
