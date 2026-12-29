import { html } from "lit";
import "virtual:brand.css";
import "./preview.css";
import "@transit/brand/elements.client.js";

/** Every look a component has, in the order a picture shows them. */
const LOOKS = [
  { language: "he", theme: "light" },
  { language: "he", theme: "dark" },
  { language: "en", theme: "light" },
  { language: "en", theme: "dark" },
];

/** A story in one look. */
function surface({ look: { language, theme }, content }) {
  return html`<div
    class="surface"
    lang=${language}
    dir=${language === "he" ? "rtl" : "ltr"}
    data-theme=${theme}
  >
    ${content}
  </div>`;
}

/** A choice in the toolbar. */
function choice({ icon, description, items }) {
  return { description, toolbar: { icon, dynamicTitle: true, items } };
}

export default {
  tags: ["autodocs"],
  decorators: [
    // In the language and theme picked in the toolbar, or in all four looks at once.
    (story, { globals }) =>
      html`${(globals.looks === "all" ? LOOKS : [globals]).map((look) =>
        // The story reads its language from the globals, for its words.
        surface({ look, content: story({ globals: { ...globals, ...look } }) }),
      )}`,
  ],
  parameters: { layout: "fullscreen" },
  globalTypes: {
    language: choice({
      icon: "globe",
      description: "Language and direction",
      items: [
        { value: "he", title: "עברית" },
        { value: "en", title: "English" },
      ],
    }),
    theme: choice({
      icon: "contrast",
      description: "Light or dark",
      items: [
        { value: "light", title: "Light" },
        { value: "dark", title: "Dark" },
      ],
    }),
    looks: choice({
      icon: "grid",
      description: "One look, or all four",
      items: [
        { value: "one", title: "One look" },
        { value: "all", title: "All four looks" },
      ],
    }),
  },
  initialGlobals: { language: "he", theme: "light", looks: "one" },
};
