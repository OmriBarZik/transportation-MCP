import type { IconName } from "../../atoms/Icon/icon.types.ts";

export type IconButtonProps = {
  /** The drawing: only one that everybody knows, such as the arrows of a full screen. */
  icon: IconName;
  /** What it does, in a few words. A picture alone says nothing to a screen reader. */
  label?: string;
  /** With no edge, beside something that matters more. It is still as large as a finger. */
  quiet?: boolean;
};
