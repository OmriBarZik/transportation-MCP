/** A page of the view: a tool result, what a reader taps in it, and the trip the server answers with ("none": it fails). */
export type ViewPage = { name: string; fixture: string; taps: string[]; trip: string };

export type ShowViewProps = {
  fixture: string;
  trip: string;
  language: string;
  scheme: string;
  /** The website's address, for its fonts; without it the view uses the computer's own. */
  siteOrigin?: string | undefined;
};
