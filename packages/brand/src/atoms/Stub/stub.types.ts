import type { Mode } from "../../tokens/mode.types.ts";

export type StubProps = {
  /** The element: `p` on its own or in a list, `td` in a table, `span` in a piece that already says the number. */
  as?: "p" | "td" | "span";
  /** The line's number, as the sign on the bus has it. A train has its train number. */
  number?: string | number;
  /** The word "line" in the reader's language, for screen readers only. */
  line?: string;
  /** The kind of transport in words, for whoever can't see the colour: "Bus". */
  kind?: string;
  /** The kind of transport, which is the colour. Leave it out when something around the stub sets it. */
  mode?: Mode;
};
