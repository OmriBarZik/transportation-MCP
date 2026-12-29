// The view's clock, put into its frame before its own script runs: time stands
// still at window.testStart until a test calls passTime(), so a refresh every 30 seconds
// needs no waiting and always shows the same times.
if (window !== top) {
  const RealDate = Date;
  const timers = new Map();
  let now = window.testStart;
  let nextId = 1;

  window.Date = class extends RealDate {
    constructor(...parts) {
      super(...(parts.length ? parts : [now]));
    }

    static now() {
      return now;
    }
  };

  const add =
    (every) =>
    (run, wait, ...args) => {
      const id = nextId++;
      const gap = Math.max(1, Number(wait) || 0);
      timers.set(id, { due: now + gap, every: every ? gap : 0, run: () => run(...args) });
      return id;
    };
  const remove = (id) => void timers.delete(id);
  window.setTimeout = add(false);
  window.setInterval = add(true);
  window.clearTimeout = remove;
  window.clearInterval = remove;

  /** Move the clock on, running what is due on the way, in order. */
  window.passTime = (ms) => {
    const end = now + ms;
    for (;;) {
      const [next] = [...timers]
        .filter(([, { due }]) => due <= end)
        .toSorted(([, one], [, two]) => one.due - two.due);
      if (!next) {
        break;
      }
      const [id, timer] = next;
      now = timer.due;
      if (timer.every) {
        timer.due += timer.every;
      } else {
        timers.delete(id);
      }
      timer.run();
    }
    now = end;
  };
}
