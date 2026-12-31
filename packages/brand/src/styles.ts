import AGE_CSS from "./tokens/age.css" with { type: "text" };
import ARRIVAL_TIME_CSS from "./molecules/ArrivalTime/arrival-time.css" with { type: "text" };
import BASE_CSS from "./tokens/base.css" with { type: "text" };
import BUTTON_CSS from "./atoms/Button/button.css" with { type: "text" };
import CHIP_CSS from "./atoms/Chip/chip.css" with { type: "text" };
import CHIP_ROW_CSS from "./molecules/ChipRow/chip-row.css" with { type: "text" };
import DESTINATION_CSS from "./molecules/Destination/destination.css" with { type: "text" };
import SCALE_CSS from "./atoms/Scale/scale.css" with { type: "text" };
import STOCK_CSS from "./tokens/stock.css" with { type: "text" };
import STRIP_CSS from "./atoms/Strip/strip.css" with { type: "text" };
import STUB_CSS from "./atoms/Stub/stub.css" with { type: "text" };

/** The styles of every shared component, for the website's stylesheet and the view's. */
export const COMPONENT_CSS: string = [
  BASE_CSS,
  STOCK_CSS,
  STRIP_CSS,
  SCALE_CSS,
  STUB_CSS,
  DESTINATION_CSS,
  ARRIVAL_TIME_CSS,
  AGE_CSS,
  BUTTON_CSS,
  CHIP_CSS,
  CHIP_ROW_CSS,
].join("\n");

/**
 * A class for each minute of the hour, for HTML drawn on a server: the
 * website's policy allows no inline style. The views set `--m` themselves.
 */
export const MINUTE_CSS: string = Array.from(
  { length: 61 },
  (_empty, minute) => `.m${minute} { --m: ${minute}; }`,
).join("\n");
