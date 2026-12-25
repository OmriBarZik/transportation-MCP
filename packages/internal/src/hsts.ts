import type { Handler } from "./hsts.types.ts";

/**
 * HSTS for one host: browsers that saw it reach the site only over HTTPS for a
 * year. No `includeSubDomains` and no `preload`: the header is sent by these
 * servers for their own host, and leaves the zone's other sites alone.
 */
export const HSTS_VALUE = "max-age=31536000";

/**
 * The response with `Strict-Transport-Security` set. A response whose headers
 * can't change (`Response.redirect`) is copied first.
 */
export function withHsts(response: Response): Response {
  try {
    response.headers.set("Strict-Transport-Security", HSTS_VALUE);
    return response;
  } catch {
    const copy = new Response(response.body, response);
    copy.headers.set("Strict-Transport-Security", HSTS_VALUE);
    return copy;
  }
}

/** A handler whose every response carries HSTS (`withHsts`). */
export function secure<Args extends unknown[]>(
  handler: Handler<Args>,
): (...args: Args) => Promise<Response> {
  return async (...args: Args): Promise<Response> => withHsts(await handler(...args));
}
