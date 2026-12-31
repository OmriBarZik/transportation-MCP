import { TransitScale } from "../atoms/Scale/scale.client.js";
import { TransitStrip } from "../atoms/Strip/strip.client.js";

// Every shared element, ready to use: for a view and for Storybook. The website needs none of this.
customElements.define("transit-scale", TransitScale);
customElements.define("transit-strip", TransitStrip);
