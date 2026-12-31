export type CopyBoxProps = {
  /** Its name on the page: the button's `data-copy`, and the text's id after `text-`. */
  name?: string;
  /** The text itself, exactly as it is copied. Always written left to right. */
  text?: string;
  /** What the button says. */
  button?: string;
  /** What a screen reader says for the button, when a page has several: "Copy: the address for Claude". */
  says?: string;
  /** Show the button from the start. Leave it out on a page that also works without a script. */
  ready?: boolean;
};
