---
paths:
  - "**/*.ts"
  - "**/*.js"
---

# Performance: functions that capture variables

A function written inside another one captures the variables it uses from it. That has two costs. Making and calling
it takes up to about 60 ns in Bun 1.5, against 1 to 8 ns for a function outside that takes its values as props. And
what it captures stays in memory for as long as the function does.

Neither matters for most functions, so this is not a ban. It matters in the two places below. Rules marked _(lint)_
are enforced by `lint/closures.ts` (loaded by `bunfig.toml`); the rest is checked in review.

1. **No capturing function per row.** In code that runs for every row of the feed, of the timetable or of Stride's
   positions, don't write a function inside the loop, or inside a `map` or `filter` over the rows. Use a plain loop,
   or a function outside that takes what it needs as props. _(lint: `closures/no-closure-per-row`, in
   `servers/mcp-server/src/sources/` and `util/csv.ts`)_

   ```ts
   // Bad: one new function for each of the 35,000 stops.
   for (const stop of stops) {
     if (words.every((word) => stop.text.includes(word))) { … }
   }

   // Good: `includesEvery` is made once, and loops inside.
   for (const stop of stops) {
     if (includesEvery({ text: stop.text, words })) { … }
   }
   ```

2. **A function that is kept holds only small values.** A function is kept when it outlives the call that made it: a
   timer, a listener, a function that is returned, or one stored in a field or a list. All functions made in one
   scope share it, so a kept function also holds what only its neighbours use. Make it in a function of its own, and
   pass that the values it needs. _(lint: `closures/no-hidden-capture`, for what only a neighbour uses)_

   ```ts
   // Bad: the timer never uses `rows`, but `total` does, so all of them stay in memory.
   function report({ rows, logger }: ReportProps): void {
     const total = () => rows.reduce((sum, row) => sum + row.count, 0);
     const count = total();
     setInterval(() => logger.info("rows", { count }), REPORT_INTERVAL_MS);
   }

   // Good: `startReport` never sees `rows`.
   function report({ rows, logger }: ReportProps): void {
     const count = rows.reduce((sum, row) => sum + row.count, 0);
     startReport({ count, logger });
   }

   function startReport({ count, logger }: StartReportProps): void {
     setInterval(() => logger.info("rows", { count }), REPORT_INTERVAL_MS);
   }
   ```

3. **In review, look for what the linter can't know:** how many times code runs, and how big a value is.
   - A kept function that itself uses something big (the feed, a file's bytes, a list of rows): take the few values
     it needs out first, and capture those.
   - A capturing function per row outside the folders of rule 1.
   - A listener on something that outlives the call, added on every request and never removed.

**Leave these as they are:** a function that runs once (at startup, on SIGTERM, like `stopOnSignal`), one that lives
as long as the process and holds only what the process needs anyway, a tool's or the SDK's handlers (six per request,
about 0.3 µs), a cache's `loader`, and callbacks over short lists. There, write whatever reads best.

To keep a function that the linter refuses, say why:
`// eslint-disable-next-line closures/no-closure-per-row -- two uploads, once a day`.
