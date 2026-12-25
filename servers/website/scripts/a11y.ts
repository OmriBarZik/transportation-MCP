import { source as axeSource } from "axe-core";
import { type } from "arktype";
import { createLogger } from "@transit/logger";
import { createInternalGuard } from "@transit/internal";
import { createMetrics } from "@transit/metrics";
import { Interactions } from "../src/interactions.ts";
import { A11Y_PATHS } from "../src/pages.ts";
import { SentBytes } from "../src/sent-bytes.ts";
import { Website } from "../src/website.ts";
import type { CheckVisitProps, Visit } from "./a11y.types.ts";

/** WCAG 2.2 up to AA, and axe's own good practices. */
const RULES = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];
/** Every page in both languages and the 404 page in both, from the list the routes come from. */
const PATHS = A11Y_PATHS;
/** 320 is a phone, and a 1280 pixel window zoomed to 400% (WCAG 1.4.10). */
const WIDTHS = [320, 768, 1280];
const SCHEMES = ["light", "dark"] as const;

const problemList = type({ rule: "string", element: "string" }).array();
const logger = createLogger({ scope: "a11y" });

/** Problems axe finds on a page seen this way, plus sideways scrolling of the whole page. */
async function checkVisit({ origin, path, width, scheme }: CheckVisitProps): Promise<number> {
  await using view = new Bun.WebView({ backend: "chrome", width, height: 800 });
  // A page must be open before Chrome takes settings for it.
  await view.navigate(`${origin}/internal/health`);
  await view.cdp("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-color-scheme", value: scheme }],
  });
  await view.navigate(`${origin}${path}`);
  await view.evaluate(`(() => { ${axeSource} })()`);
  const found = problemList.assert(
    await view.evaluate(`(async () => {
      const result = await axe.run(document, { runOnly: ${JSON.stringify(RULES)} });
      const problems = result.violations.flatMap((violation) =>
        violation.nodes.map((node) => ({ rule: violation.id, element: node.html.slice(0, 200) })));
      if (document.documentElement.scrollWidth > innerWidth) {
        problems.push({ rule: "page scrolls sideways", element: "html" });
      }
      if (matchMedia("(prefers-color-scheme: dark)").matches !== ${scheme === "dark"}) {
        problems.push({ rule: "colour scheme was not applied", element: "html" });
      }
      return problems;
    })()`),
  );
  for (const problem of found) {
    logger.error("accessibility problem", { path, width, scheme, ...problem });
  }
  return found.length;
}

/** Check every page at every width, in light and dark. Needs Chrome installed. */
async function main(): Promise<number> {
  const counter = createMetrics({ service: "a11y", version: "0" }).counter({
    name: "unused",
    description: "Never sent",
  });
  const website = new Website({
    mcpUrl: "https://transit.example.org/mcp",
    siteUrl: "https://transit.example.org",
    interactions: new Interactions({ counter }),
    sent: new SentBytes({ counter }),
    guard: createInternalGuard({
      metrics: createMetrics({ service: "a11y", version: "0" }),
      logger,
    }),
  });
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    routes: website.routes(),
    fetch: website.fallback,
  });
  const visits: Visit[] = PATHS.flatMap((path) =>
    WIDTHS.flatMap((width) => SCHEMES.map((scheme) => ({ path, width, scheme }))),
  );
  let problems = 0;
  for (const visit of visits) {
    problems += await checkVisit({ origin: server.url.origin, ...visit });
  }
  await server.stop(true);
  logger.info("checked", { visits: visits.length, problems });
  return problems === 0 ? 0 : 1;
}

process.exit(await main());
