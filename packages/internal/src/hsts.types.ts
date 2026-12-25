/** A route handler, or Bun.serve's `fetch`: whatever it takes, it answers with a Response. */
export type Handler<Args extends unknown[]> = (...args: Args) => Response | Promise<Response>;
