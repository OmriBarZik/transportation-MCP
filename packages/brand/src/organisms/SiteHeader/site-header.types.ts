/** A link and its words. */
export type HeaderLink = { href: string; text: string };

export type SiteHeaderProps = {
  /** The way past the header, for the keyboard and for screen readers. */
  skip?: HeaderLink;
  /** The project's name, the same in every language. */
  name?: string;
  /** What a screen reader calls the links. */
  navigation?: string;
  /** The parts of this page. Leave them out on a page with one part. */
  links?: readonly HeaderLink[];
  /** This page in the other language, named in that language. */
  other?: HeaderLink & { language: string };
};
