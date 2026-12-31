import BUS_STOP from "@transit/brand/illustrations/bus-stop.svg?url";
import LOGO from "@transit/brand/illustrations/logo.svg?url";
import Box from "../drawing/Box.astro";
import { looks, place } from "../drawing/drawing.ts";
import type { AstroMeta } from "../drawing/drawing.types.ts";

export default { title: "Illustrations", component: Box } satisfies AstroMeta;

/** The stop where the bus never came: the website's page for an address that doesn't exist. */
export const BusStop = looks(() =>
  place({
    component: Box,
    props: { class: "example-card bus" },
    content: place({
      component: Box,
      props: { as: "img", class: "drawing", src: BUS_STOP, width: 420, height: 236, alt: "" },
    }),
  }),
);

/** The logo, in the browser's tab and on a phone's home screen. */
export const Logo = looks(() =>
  place({
    component: Box,
    props: { as: "img", class: "drawing", src: LOGO, width: 96, height: 96, alt: "" },
  }),
);
