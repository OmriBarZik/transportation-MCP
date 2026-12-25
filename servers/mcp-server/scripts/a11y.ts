import { source as axeSource } from "axe-core";
import { type } from "arktype";
import { createLogger } from "@transit/logger";
import { transitViewHtml } from "../src/ui/view.ts";
import type { CheckVisitProps, ViewPageProps, Visit } from "./a11y.types.ts";

/** WCAG 2.2 up to AA, and axe's own good practices: the same rules as the website. */
const RULES = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];
/** Tool results the view draws: live and planned boards and a line (test/fixtures/views). */
const FIXTURES = ["stop-live", "stop-planned-rail", "stop-planned-bus", "line-stops"];
/** 320 is a phone, and a chat column; 768 a wide chat. */
const WIDTHS = [320, 768];
const LANGUAGES = ["he", "en"] as const;
const SCHEMES = ["light", "dark"] as const;
const FIXTURE_DIR = new URL("../test/fixtures/views/", import.meta.url);

const problemList = type({ rule: "string", element: "string" }).array();
const logger = createLogger({ scope: "a11y" });

/**
 * The view as an Apps SDK host shows it: the tool result, locale and theme on
 * `window.openai` before the view's script runs (the view's own fallback path).
 */
async function viewPage({ fixture, language, scheme }: ViewPageProps): Promise<Response> {
  if (!FIXTURES.includes(fixture)) {
    return new Response("not found", { status: 404 });
  }
  const toolOutput: unknown = await Bun.file(new URL(`${fixture}.json`, FIXTURE_DIR)).json();
  const host = JSON.stringify({ toolOutput, locale: language, theme: scheme }).replaceAll(
    "<",
    "\\u003c",
  );
  const html = transitViewHtml(undefined).replace(
    "<script>",
    `<script>window.openai = ${host};</script>\n<script>`,
  );
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } });
}

/** Problems axe finds in the view seen this way, every row shown, plus sideways scrolling. */
async function checkVisit({
  origin,
  fixture,
  width,
  language,
  scheme,
}: CheckVisitProps): Promise<number> {
  await using view = new Bun.WebView({ backend: "chrome", width, height: 800 });
  await view.navigate(`${origin}/view/${fixture}/${language}/${scheme}`);
  await view.evaluate(`(() => { ${axeSource} })()`);
  const found = problemList.assert(
    await view.evaluate(`(async () => {
      document.querySelector("button.more")?.click();
      const result = await axe.run(document, { runOnly: ${JSON.stringify(RULES)} });
      const problems = result.violations.flatMap((violation) =>
        violation.nodes.map((node) => ({ rule: violation.id, element: node.html.slice(0, 200) })));
      if (document.documentElement.scrollWidth > innerWidth) {
        problems.push({ rule: "view scrolls sideways", element: "html" });
      }
      if (!document.querySelector("h1")) {
        problems.push({ rule: "the tool result was not drawn", element: "main" });
      }
      return problems;
    })()`),
  );
  for (const problem of found) {
    logger.error("accessibility problem", { fixture, width, language, scheme, ...problem });
  }
  return found.length;
}

/** Check every tool result at every width, in both languages, light and dark. Needs Chrome installed. */
async function main(): Promise<number> {
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    routes: {
      "/view/:fixture/:language/:scheme": async (request) => await viewPage(request.params),
    },
    fetch: () => new Response("not found", { status: 404 }),
  });
  const visits: Visit[] = FIXTURES.flatMap((fixture) =>
    WIDTHS.flatMap((width) =>
      LANGUAGES.flatMap((language) =>
        SCHEMES.map((scheme) => ({ fixture, width, language, scheme })),
      ),
    ),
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
