export type TicketCardProps = {
  /** The headline's id, for the page's "skip to content" link to lead to. */
  id?: string;
  /** What the page is about, in a few loud words. It is the page's one `h1`. */
  headline?: string;
  /** The same in a sentence or two. */
  lead?: string;
  /** When the page last changed, for a policy. */
  updated?: string;
  /** The one thing to do. `count` is what the website's script reports when someone does it. */
  action?: { href: string; text: string; count?: string };
};
