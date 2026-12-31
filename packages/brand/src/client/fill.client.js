/**
 * Put data in a blank component: one drawn with no data, so every part is there.
 *
 * Data goes by the names in `data-part`. Text goes in as text, never as HTML. An
 * object fills the parts inside, a list repeats the part, and `null` takes it
 * out. A part that isn't named stays as it came. Two names are about the element
 * itself: `$` holds its attributes, and `$text` its own text.
 */
export function fill({ node, data }) {
  if (data === null || data === undefined) {
    node.remove();
  } else if (typeof data === "object") {
    for (const [name, value] of Object.entries(data)) {
      fillPart({ node, name, value });
    }
  } else {
    node.textContent = String(data);
  }
  return node;
}

/** One name of the data: the element's own attributes or text, or a part inside it. */
function fillPart({ node, name, value }) {
  if (name === "$") {
    for (const [attribute, text] of Object.entries(value)) {
      node.setAttribute(attribute, text);
    }
    return;
  }
  if (name === "$text") {
    node.textContent = value;
    return;
  }
  const part = node.querySelector(`[data-part="${name}"]`);
  if (Array.isArray(value)) {
    part.replaceWith(...value.map((data) => fill({ node: part.cloneNode(true), data })));
  } else {
    fill({ node: part, data: value });
  }
}

/** The words around the data (`data-word`), in the reader's language. */
export function say({ node, words }) {
  for (const place of node.querySelectorAll("[data-word]")) {
    place.textContent = words[place.dataset.word];
  }
  return node;
}
