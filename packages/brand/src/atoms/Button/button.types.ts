export type ButtonProps = {
  /** `filled` is the one thing to do on a screen, and `outlined` is anything else. */
  look?: "filled" | "outlined";
  /** An address makes it a link. Without one it is a `<button>`. */
  href?: string;
};
