import type { GuideApp, StepPart } from "@transit/brand/organisms/AppGuide/app-guide.types.ts";
import { MCP_URL_MARK } from "./addresses.ts";
import { APP_NAMES } from "./content.ts";
import { copyText } from "./copy-text.ts";
import { APPS } from "./interactions.ts";
import type { Content, Step } from "./content.types.ts";

/** Names of buttons in other apps, and a path: they stay on one line, read left to right. */
const NAMES =
  /(Add custom connector|Add custom MCP server|New Connector|Add Connector|Add it|MCP: Add Server|~\/\.cursor)/;

/** A step's words in pieces: its link stands in `{…}`, and a step with no link may name buttons. */
export function stepParts(step: Step): StepPart[] {
  const { text, link } = step;
  if (link) {
    const [before = "", label = "", after = ""] = text.split(/[{}]/);
    return [
      { text: before },
      { text: label, href: link.href, count: `link/${link.name}` },
      { text: after },
    ].filter((part) => part.text);
  }
  // With a group in the pattern, `split` keeps the names, at every second place.
  return text
    .split(NAMES)
    .map((piece, index) => ({ text: piece, isName: index % 2 === 1 }))
    .filter((part) => part.text);
}

/** How to add the server in every app, for the page's guide. */
export function guideApps(content: Content): GuideApp[] {
  return APPS.map((app) => {
    const { steps, copies, note } = content.apps[app];
    return {
      id: app,
      name: APP_NAMES[app],
      steps: steps.map((step) => ({
        parts: stepParts(step),
        ...(step.copy && {
          copy: {
            text: copyText({ app, mcpUrl: MCP_URL_MARK }),
            says: `${content.copy.button}: ${copies}`,
          },
        }),
      })),
      ...(note && { note }),
    };
  });
}
