---
paths:
  - "packages/brand/**"
  - "packages/storybook/**"
  - "servers/website/src/**"
  - "servers/mcp-server/view/**"
---

# The design system: five levels

The website and the MCP views are made of the same pieces, in the five levels of
[Atomic Design](https://atomicdesign.bradfrost.com). Use these names, and no others, in code, docs and pull requests.

| Level        | What it is                                                 | May be made of                       | Where it lives                                                    |
| ------------ | ---------------------------------------------------------- | ------------------------------------ | ----------------------------------------------------------------- |
| **Atom**     | One thing that stops being useful if you split it          | No other component                   | `packages/brand/src/atoms`                                        |
| **Molecule** | A few atoms that do one job                                | Atoms                                | `packages/brand/src/molecules`                                    |
| **Organism** | A whole part of a screen, such as a board                  | Atoms, molecules and other organisms | `packages/brand/src/organisms`                                    |
| **Template** | The layout of a page or a screen, with no words of its own | All three                            | `src/templates` of the website, `view/src/templates` of the views |
| **Page**     | A template with real words, at an address                  | Templates                            | `src/pages` of the website, `view/src/pages` of the views         |

Under them are the **tokens** (`packages/brand/src/tokens`): colours, type sizes, spacing, shadows, viewports.

1. **The first three levels live only in `packages/brand`,** and templates and pages only in the website and the views.
   The brand never imports from a server. _(test: `packages/brand/test/levels.test.ts`)_
2. **Each component has a folder of its own,** named after it, with its `.astro` file, its styles and its types.
   _(test: the same)_
3. **Look for a component before you write one.** The Storybook has all of them (`bun run storybook`). A piece that is used
   once and has nothing to reuse stays in its template.
4. **Take every colour, gap, type size, weight, line height, font, corner and edge from the tokens,** by name: `var(--space-12)`, never `12px`.
   This holds in stylesheets, in `.astro` files and in what a script sets. There are no shadows. _(lint:
   `transit/use-tokens`, which names the token to use)_
   - **Fine without a token:** 0, `none`, `currentColor`, percentages, `em` (a space that belongs to its text), the
     colours of the reader's system, and a margin of minus half a drawing's own size. Widths, heights and places are not
     checked, except for the height of a button: that is `--tap`.
   - **Leave the line height to the page** wherever you can. `--line-close` is for short lines that belong together, and
     `--line-one` for a number that is always alone.
   - **Leave an icon to `Icon`:** its size (`size="small"` among words), that it never shrinks and which way it points. A
     component may only say where the icon stands and its colour. _(lint: `transit/icon-sets-itself`; types: `Icon` takes
     no `class` and no `style`)_
   - **An exception says why,** on the line before, and goes when it is no longer one. _(lint: `transit/say-why`)_
     `/* eslint-disable-next-line transit/use-tokens -- 22px, the number on a stub */`
   - **A value that comes back, with one meaning, is a new token:** give it a name in `tokens.css`, and a line in the
     Storybook's Tokens page. Don't write the same exception twice.
5. **Only a page asks how wide the window is,** by the name of a step: `@media (--sm)`. A component asks how wide its own
   place is, with one of the same five numbers: `@container (width >= 36rem)`. Write the phone layout first, and let the
   steps change it. _(lint: `transit/use-tokens`; test: `packages/brand/test/viewports.test.ts`)_
6. **A component works without JavaScript** when it is drawn with data. Drawn without data it is blank, with every part
   in it, for a script to fill (`packages/brand/src/client/fill.client.js`).
7. **The views' script writes no tags.** It says what goes in each part of a blank: `draw({ id: "trip", data })`. The one
   thing it draws by itself is what is on the map. _(test: `servers/mcp-server/test/view.test.ts`)_ It follows
   `code-style.md`, like the TypeScript around it. _(lint)_
8. **A new component comes with its page in the Storybook,** its stories and their pictures.
   _(test: `packages/storybook/test/docs.test.ts`)_
