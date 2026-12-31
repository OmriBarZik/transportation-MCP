import Scale from "@transit/brand/atoms/Scale.astro";
import Strip from "@transit/brand/atoms/Strip.astro";
import { looks, place, tryIt } from "../../drawing/drawing.ts";
import type { AstroMeta } from "../../drawing/drawing.types.ts";

export default { title: "Atoms/Scale", component: Scale } satisfies AstroMeta;

/** The words come from the page's language. A view sets them as attributes. */
export const TryIt = tryIt({
  blank: "Scale",
  args: {},
  data: ({ words: { now, hour } }) => ({ $: { now, hour } }),
});

/** Now, the quarters, and an hour from now. */
export const AnHour = looks(({ words: { now, hour } }) =>
  place({ component: Scale, props: { now, hour } }),
);

/** Its minutes stand right above the strip's. */
export const OverAStrip = looks(({ words: { now, hour } }) => [
  place({ component: Scale, props: { now, hour } }),
  place({
    component: Strip,
    props: { mode: "rail", planned: [0, 15, 30, 45, 60], live: [15] },
  }),
]);
