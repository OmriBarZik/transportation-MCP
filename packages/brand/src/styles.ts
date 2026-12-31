/**
 * A class for each minute of the hour, for HTML drawn before it is sent: the
 * website's policy allows no inline style. The views set `--m` themselves.
 */
export const MINUTE_CSS: string = Array.from(
  { length: 61 },
  (_empty, minute) => `.m${minute} { --m: ${minute}; }`,
).join("\n");
