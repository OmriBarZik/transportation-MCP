import AppGuide from "@transit/brand/organisms/AppGuide.astro";
import { looks, place, tryIt } from "../../drawing/drawing.ts";
import type { AstroMeta } from "../../drawing/drawing.types.ts";

const APPS = ["Claude", "ChatGPT", "Grok", "Muse", "VS Code"] as const;
const ADDRESS = "https://transit.example.org/mcp";

export default { title: "Organisms/AppGuide", component: AppGuide } satisfies AstroMeta;

/** Pick how many apps there are. Scroll the steps sideways to see the next one. */
export const TryIt = tryIt({
  blank: "AppGuide",
  args: { apps: 3 },
  data: ({ args: { apps }, words }) => ({
    pick: words.pick,
    chips: APPS.slice(0, apps).map((chip) => ({ chip })),
    panels: APPS.slice(0, apps).map((name) => ({
      name,
      stops: words.steps.map((stop) => ({ stop })),
      last: { stop: words.after },
      note: words.board.note,
    })),
  }),
});

/** One app's steps in view: a link, the name of a button, and a text to copy. */
export const Steps = looks(({ words }) =>
  place({
    component: AppGuide,
    props: {
      apps: APPS.map((name) => ({
        id: name,
        name,
        steps: [
          { parts: [{ text: words.steps[0], href: "#settings" }] },
          { parts: [{ text: "Add custom connector", isName: true }] },
          { parts: [{ text: words.steps[1] }], copy: { text: ADDRESS, says: words.copy.says } },
        ],
        note: words.board.note,
      })),
      words: {
        pick: words.pick,
        steps: words.pick,
        copy: words.copy.button,
        done: "",
        failed: "",
        last: words.after,
      },
    },
  }),
);
