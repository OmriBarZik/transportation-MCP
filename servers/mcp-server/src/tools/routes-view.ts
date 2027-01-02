import { type } from "arktype";
import { documented } from "./tool.ts";
import { routesInput } from "./routes.ts";
import { clockTime, serviceDate, viewLanguage } from "./shared.ts";
import type { JsonObject } from "../service.types.ts";
import type { RoutesViewProps } from "./routes-view.types.ts";

/** What the routes view is drawn from: the ways to follow, the words over them, and the assistant's own pick. */
export const routesViewInput = routesInput.merge({
  from: documented({
    schema: type("1 <= string <= 80"),
    description:
      "Where the rider sets out, in the user's language and as short as a sign, such as 'German Colony, Haifa'.",
  }),
  to: documented({
    schema: type("1 <= string <= 80"),
    description: "Where the rider is going, in the user's language and as short as a sign.",
  }),
  "pick?": documented({
    schema: type({
      way: documented({
        schema: type("1 <= number.integer <= 6"),
        description: "The number of the way you recommend, counted from 1 in `ways`.",
      }),
      "reason?": documented({
        schema: type("string <= 200"),
        description:
          "Why you picked it for this user, in one short sentence in their language. No times in it: they change while the view is open.",
      }),
    }),
    description:
      "Your own recommendation. It is shown as yours, and the view says when what happens on the road changes it.",
  }),
  "language?": viewLanguage,
});

/** The view's own refresh: the same ways, and the departure the reader has open. */
export const routesRefreshInput = routesViewInput.merge({
  "taken?": documented({
    schema: type({
      way: "1 <= number.integer <= 6",
      time: clockTime("When its first ride was to leave, HH:MM Israel time."),
      date: serviceDate,
    }),
    description: "A departure to keep following after it left.",
  }),
});

/**
 * The data of the routes view: the live times along the ways, whose words and pick they
 * come with, and the arguments that ask for the same again.
 */
export async function routesView({ service, args }: RoutesViewProps): Promise<JsonObject> {
  const { from, to, pick, language, taken, ...asked } = args;
  const data = await service.getRouteTimes({ ...asked, taken });
  const date = asked.depart_after || asked.date ? String(data.date) : undefined;
  return {
    ...data,
    from,
    to,
    pick: pick && pick.way <= asked.ways.length ? pick : undefined,
    // A time without a date means the next such time, so the day it fell on goes with it.
    query: { ...asked, date, from, to, pick, language },
    view_language: language,
  };
}
