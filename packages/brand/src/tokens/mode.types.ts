/** The kinds of transport that have a card of their own colour. Each name is also the class that picks it (stock.css). */
export type Mode = "bus" | "rail" | "light_rail" | "share_taxi";

/** How old the data behind a time is. Each name is also the class that colours it (age.css). */
export type Age = "live" | "aging" | "old";
