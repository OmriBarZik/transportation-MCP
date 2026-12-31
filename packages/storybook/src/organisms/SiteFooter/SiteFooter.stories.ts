import SiteFooter from "@transit/brand/organisms/SiteFooter.astro";
import { looks, place, tryIt } from "../../drawing/drawing.ts";
import type { AstroMeta } from "../../drawing/drawing.types.ts";

export default { title: "Organisms/SiteFooter", component: SiteFooter } satisfies AstroMeta;

/** Type what the project is. While the box is empty, the example shows. */
export const TryIt = tryIt({
  blank: "SiteFooter",
  args: { text: "" },
  data: ({ args: { text }, words: { site } }) => ({
    text: text || site.footer,
    links: site.footerLinks.map((link) => ({ link })),
  }),
});

/** Side by side where there is room, and one under the other where there isn't. */
export const Links = looks(({ words: { site } }) =>
  place({
    component: SiteFooter,
    props: {
      text: site.footer,
      navigation: site.navigation,
      links: site.footerLinks.map((text) => ({ href: "#page", text })),
    },
  }),
);
