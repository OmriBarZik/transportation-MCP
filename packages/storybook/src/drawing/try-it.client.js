import { fill, say } from "@transit/brand/client/fill.client.js";

/** What stands around a component, made in the browser: the same as Surface.astro. */
function surface({ language, theme }) {
  const node = document.createElement("div");
  node.className = "surface";
  node.lang = language;
  node.dir = language === "he" ? "rtl" : "ltr";
  node.dataset.theme = theme;
  return node;
}

/** A copy of a component's blank, which Storybook has in its page. */
function copyBlank(name) {
  const template = document.querySelector(`template#blank-${name}`);
  if (!template) {
    throw new Error(`no blank of ${name} in the page: add it to blanks/src/pages/blanks.astro`);
  }
  return document.importNode(template.content.firstElementChild, true);
}

/** A component's blank filled with data once for each look, the way a view fills it. */
export function drawBlank({ name, looks }) {
  const canvas = document.createElement("div");
  for (const { look, words, data } of looks) {
    const around = surface(look);
    around.append(fill({ node: say({ node: copyBlank(name), words }), data }));
    canvas.append(around);
  }
  return canvas;
}
