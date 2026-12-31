/** A link and its words. `count` is what the website's script reports when someone follows it. */
export type FooterLink = { href: string; text: string; count?: string };

export type SiteFooterProps = {
  /** What the project is, in a sentence or two. */
  text?: string;
  /** What a screen reader calls the links. */
  navigation?: string;
  links?: readonly FooterLink[];
};
