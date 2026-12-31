import { stripMarks } from "./strip.ts";

/** "1 7 12" → [1, 7, 12]; no attribute → []. */
function minutes(text) {
  return (text ?? "").split(" ").filter(Boolean).map(Number);
}

/**
 * The next hour of a line. Printed marks are the timetable and holes are real
 * vehicles. It is a picture of what the words beside it already say, so it is
 * hidden from screen readers.
 *
 * It draws into the page itself (no shadow root), so the page's one stylesheet
 * styles it and the server can send it already drawn.
 *
 * @element transit-strip
 * @attr {string} planned - Minutes from now in the timetable, 0 to 60, with spaces between
 * @attr {string} live - Minutes until each vehicle comes, 0 to 60, with spaces between
 */
export class TransitStrip extends HTMLElement {
  static observedAttributes = ["planned", "live"];

  /** In the page: draw the marks. */
  connectedCallback() {
    this.ariaHidden = "true";
    this.draw();
  }

  /** New times: draw them. */
  attributeChangedCallback() {
    if (this.isConnected) {
      this.draw();
    }
  }

  /** Replace the marks. A strip the server drew has no attributes, and is left as it came. */
  draw() {
    if (!this.hasAttribute("planned") && !this.hasAttribute("live")) {
      return;
    }
    const times = {
      planned: minutes(this.getAttribute("planned")),
      live: minutes(this.getAttribute("live")),
    };
    this.replaceChildren(
      ...stripMarks(times).map(({ kind, minute }) => {
        const mark = document.createElement("i");
        mark.className = kind;
        mark.style.setProperty("--m", String(minute));
        return mark;
      }),
    );
  }
}
