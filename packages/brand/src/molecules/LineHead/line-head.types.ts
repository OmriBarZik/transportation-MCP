import type { StubProps } from "../../atoms/Stub/stub.types.ts";

export type LineHeadProps = Pick<StubProps, "number" | "line" | "kind" | "mode"> & {
  /** Where the line goes, without its city: the title of the page. */
  to?: string;
  /** Small words under it: who runs it, and when this trip left. */
  about?: string;
};
