import "@transit/brand/client/elements.client.js";
import "./preview.css";

/** A choice in the toolbar, for the stories to play with. */
function choice({ icon, description, items }) {
  return { description, toolbar: { icon, dynamicTitle: true, items } };
}

export default {
  tags: ["autodocs"],
  parameters: {
    layout: "fullscreen",
    options: { storySort: { order: ["How it works", "Tokens", "Atoms", "Molecules"] } },
  },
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
