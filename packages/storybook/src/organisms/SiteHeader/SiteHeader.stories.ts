import SiteHeader from "@transit/brand/organisms/SiteHeader.astro";
import { looks, place, tryIt } from "../../drawing/drawing.ts";
import type { AstroMeta } from "../../drawing/drawing.types.ts";
import type { Words } from "../../drawing/words.types.ts";
import type { SiteHeaderProps } from "@transit/brand/organisms/SiteHeader/site-header.types.ts";

/** What every page's header has. */
function shared(words: Words): SiteHeaderProps {
  const { skip, navigation, other } = words.site;
  return {
    name: "Israel Transit",
    skip: { href: "#main", text: skip },
    navigation,
    other: { href: "#other", ...other },
  };
}

export default { title: "Organisms/SiteHeader", component: SiteHeader } satisfies AstroMeta;

/** Pick how many parts the page has. With none, the list of links goes away. */
export const TryIt = tryIt({
  blank: "SiteHeader",
  args: { links: 3 },
  data: ({ args: { links }, words: { site } }) => ({
    skip: site.skip,
    name: "Israel Transit",
    navigation: links ? { links: site.links.slice(0, links).map((link) => ({ link })) } : null,
    other: { $: { lang: site.other.language }, $text: site.other.text },
  }),
});

/** The home page's, which lists its parts. On a phone they take a line of their own. */
export const HomePage = looks(({ words }) =>
  place({
    component: SiteHeader,
    props: { ...shared(words), links: words.site.links.map((text) => ({ href: "#part", text })) },
  }),
);

/** Every other page's: the name and the language. */
export const OtherPages = looks(({ words }) =>
  place({ component: SiteHeader, props: shared(words) }),
);
