/**
 * Put data in a blank component: one drawn with no data, so every part is there.
 *
 * Data goes by the names in `data-part`, and each part answers only for the parts
 * right under it, so two pieces may use the same name inside. Text goes in as
 * text, never as HTML. An object fills the parts inside, a list repeats the part,
 * and `null` or `false` takes it out. A part that isn't named, or is `true`, stays
 * as it came. Five names are about the element itself: `$` holds its attributes,
 * `$class` is added to its classes, `$text` is its own text, `$click` is what a
 * press does, and `$rows` is a list of parts of several kinds, each as its name
 * and its data.
 */
export function fill({ node, data }) {
  if (data === null || data === undefined || data === false) {
    node.remove();
  } else if (typeof data === "object") {
    for (const [name, value] of Object.entries(data)) {
      fillPart({ node, name, value });
    }
  } else if (data !== true) {
    node.textContent = String(data);
  }
  return node;
}

/** What the names that begin with `$` do to the element itself. */
const OWN = {
  $: ({ node, value }) => {
    for (const [attribute, text] of Object.entries(value)) {
      node.setAttribute(attribute, text);
    }
  },
  $class: ({ node, value }) => node.classList.add(...value.split(" ").filter(Boolean)),
  $text: ({ node, value }) => {
    node.textContent = value;
  },
  $click: ({ node, value }) => node.addEventListener("click", value),
  $rows: ({ node, value }) =>
    node.replaceChildren(
      ...value.map(([name, data]) =>
        fill({ node: findPart({ node, name }).cloneNode(true), data }),
      ),
    ),
};

/** The part around this place, or nothing when no part holds it. */
function partAround(place) {
  return place?.closest?.("[data-part]") ?? null;
}

/** The part of this name right under a node: not one that belongs to another part inside it. */
function findPart({ node, name }) {
  const owner = partAround(node);
  const found = [...node.querySelectorAll(`[data-part="${name}"]`)].find(
    (part) => partAround(part.parentElement) === owner,
  );
  if (!found) {
    throw new Error(`no part "${name}" here`);
  }
  return found;
}

/** One name of the data: something about the element itself, or a part inside it. */
function fillPart({ node, name, value }) {
  if (name in OWN) {
    OWN[name]({ node, value });
    return;
  }
  const part = findPart({ node, name });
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
