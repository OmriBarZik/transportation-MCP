import { scaleLabels } from "./scale.ts";

/**
 * The hour over a column of strips: now, the quarters, and an hour from now. A
 * picture like the strips, so it is hidden from screen readers.
 *
 * @element transit-scale
 * @attr {string} now - The word for now, in the reader's language
 * @attr {string} hour - The words for an hour from now
 */
export class TransitScale extends HTMLElement {
  static observedAttributes = ["now", "hour"];

  /** In the page: draw the labels. */
  connectedCallback() {
    this.ariaHidden = "true";
    this.draw();
  }

  /** New words: draw them. */
  attributeChangedCallback() {
    if (this.isConnected) {
      this.draw();
    }
  }

  /** Replace the labels. A scale the server drew has no attributes, and is left as it came. */
  draw() {
    if (!this.hasAttribute("now")) {
      return;
    }
    const ends = { now: this.getAttribute("now"), hour: this.getAttribute("hour") ?? "" };
    this.replaceChildren(
      ...scaleLabels(ends).map(({ text, minute }) => {
        const label = document.createElement("span");
        label.textContent = text;
        label.style.setProperty("--m", String(minute));
        return label;
      }),
    );
  }
}
