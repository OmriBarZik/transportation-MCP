/**
 * The page works without this script. It adds: copy buttons, moving between
 * the apps sideways, and totals of what is used. It keeps nothing: no cookies,
 * no storage, no identifier.
 */
{
  const root = document.documentElement;
  const rightToLeft = root.dir === "rtl";
  const track = document.querySelector(".panels");
  const row = document.querySelector(".apps");
  const status = document.querySelector('[role="status"]');
  const panels = [...track.querySelectorAll(".panel")];
  const linkOf = (panel) => row.querySelector(`a[href="#${panel.id}"]`);

  /** Add one to a total. Sends nothing when the browser asks for privacy. */
  const count = (what) => {
    if (navigator.globalPrivacyControl || navigator.doNotTrack === "1") {
      return;
    }
    navigator.sendBeacon(`/count/${root.lang}/${what}`);
  };

  /** How far an item's reading edge is from the reading edge of its scrolling box. */
  const distance = ({ box, item }) => {
    const outer = box.getBoundingClientRect();
    const inner = item.getBoundingClientRect();
    const padding = Number.parseFloat(getComputedStyle(box).paddingInlineStart) || 0;
    return rightToLeft
      ? inner.right - (outer.right - padding)
      : inner.left - (outer.left + padding);
  };

  /** Scroll a box sideways to an item, without moving the page. */
  const slide = ({ box, item, inset = 0 }) => {
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    box.scrollBy({
      left: distance({ box, item }) + (rightToLeft ? inset : -inset),
      behavior: calm ? "instant" : "smooth",
    });
  };

  /** Fade an edge of the row of apps only while an app is hidden past it. */
  const fade = () => {
    const box = row.getBoundingClientRect();
    const first = row.firstElementChild.getBoundingClientRect();
    const last = row.lastElementChild.getBoundingClientRect();
    const before = rightToLeft ? first.right - box.right : box.left - first.left;
    const after = rightToLeft ? box.left - last.left : last.right - box.right;
    row.classList.toggle("more-before", before > 1);
    row.classList.toggle("more-after", after > 1);
  };

  let current;
  let counted = panels[0].id;
  let settle;

  /** Mark the app in view, and count it once the view has settled on it. */
  const mark = (panel) => {
    if (panel === current) {
      return;
    }
    current = panel;
    for (const other of panels) {
      if (other === panel) {
        linkOf(other).setAttribute("aria-current", "true");
      } else {
        linkOf(other).removeAttribute("aria-current");
      }
    }
    slide({ box: row, item: linkOf(panel), inset: 44 });
    clearTimeout(settle);
    settle = setTimeout(() => {
      if (current.id !== counted) {
        counted = current.id;
        count(`app/${counted}`);
      }
    }, 800);
  };

  for (const panel of panels) {
    linkOf(panel).addEventListener("click", (event) => {
      event.preventDefault();
      slide({ box: track, item: panel });
      // As a link to a place in the page does, move the reader there too.
      panel.querySelector("h3").focus({ preventScroll: true });
    });
  }
  track.addEventListener(
    "scroll",
    () => {
      mark(
        panels.reduce((nearest, panel) =>
          Math.abs(distance({ box: track, item: panel })) <
          Math.abs(distance({ box: track, item: nearest }))
            ? panel
            : nearest,
        ),
      );
    },
    { passive: true },
  );
  row.addEventListener("scroll", fade, { passive: true });
  new ResizeObserver(fade).observe(row);
  mark(panels.find((panel) => `#${panel.id}` === location.hash) ?? panels[0]);
  if (current !== panels[0]) {
    slide({ box: track, item: current });
  }

  for (const button of document.querySelectorAll("[data-copy]")) {
    const label = button.textContent;
    let restore;
    button.hidden = false;
    button.addEventListener("click", async () => {
      const text = document.querySelector(`#text-${button.dataset.copy}`);
      let done = true;
      try {
        await navigator.clipboard.writeText(text.textContent);
      } catch {
        done = false;
        getSelection().selectAllChildren(text);
      }
      if (done) {
        count(`copy/${button.dataset.copy}`);
        button.textContent = status.dataset.done;
      }
      // Emptied first, so the same words are announced again.
      status.textContent = "";
      requestAnimationFrame(() => {
        status.textContent = done ? status.dataset.done : status.dataset.failed;
        status.classList.toggle("sr", done);
      });
      clearTimeout(restore);
      restore = setTimeout(() => {
        button.textContent = label;
        // A failure stays, as it says what to do; "Copied" would only be stale.
        if (done) {
          status.textContent = "";
        }
      }, 3000);
    });
  }

  document.addEventListener("click", (event) => {
    const link = event.target.closest("[data-count]");
    if (link) {
      count(link.dataset.count);
    }
  });

  count("view/page");
}
