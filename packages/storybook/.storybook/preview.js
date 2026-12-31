import "@transit/brand/client/elements.client.js";
import "./preview.css";

/** A choice in the toolbar, for the stories to play with. */
function choice({ icon, description, items }) {
  return { description, toolbar: { icon, dynamicTitle: true, items } };
}

export default {
  parameters: {
    layout: "fullscreen",
    // Each component's page says how to use it, so a story has no code under it.
    docs: { story: { height: "auto" }, canvas: { sourceState: "none" } },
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
  argTypesEnhancers: [({ parameters, argTypes }) => parameters.tryIt ?? argTypes],
  initialGlobals: { language: "he", theme: "light", looks: "one" },
};
