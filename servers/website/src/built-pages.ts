import { escapeHtml } from "@transit/brand";
import NOT_FOUND_EN from "../dist/pages/en/404.html" with { type: "text" };
import ACCESSIBILITY_EN from "../dist/pages/en/accessibility.html" with { type: "text" };
import HOME_EN from "../dist/pages/en/index.html" with { type: "text" };
import PRIVACY_EN from "../dist/pages/en/privacy.html" with { type: "text" };
import NOT_FOUND_HE from "../dist/pages/404.html" with { type: "text" };
import ACCESSIBILITY_HE from "../dist/pages/accessibility.html" with { type: "text" };
import HOME_HE from "../dist/pages/index.html" with { type: "text" };
import PRIVACY_HE from "../dist/pages/privacy.html" with { type: "text" };
import { MCP_URL_MARK } from "./addresses.ts";
import { assetUrl } from "./assets.ts";
import type { PageHtmlProps } from "./built-pages.types.ts";
import type { Language } from "./interactions.types.ts";

/** Every page Astro built from src/pages (scripts/build-pages.ts), by its address. */
const BUILT: Readonly<Record<string, string>> = {
  "/": HOME_HE,
  "/privacy": PRIVACY_HE,
  "/accessibility": ACCESSIBILITY_HE,
  "/en": HOME_EN,
  "/en/privacy": PRIVACY_EN,
  "/en/accessibility": ACCESSIBILITY_EN,
};
const NOT_FOUND: Readonly<Record<Language, string>> = { he: NOT_FOUND_HE, en: NOT_FOUND_EN };

/** A built page with the real address of every file it loads: the build leaves out their hashes. */
function withAssetUrls(html: string): string {
  return html.replaceAll(/(?<=")\/assets\/([\w.-]+)(?=")/g, (_address, name: string) =>
    assetUrl(name),
  );
}

/** A page ready to send, with this website's MCP address in it. */
export function pageHtml({ path, mcpUrl }: PageHtmlProps): string {
  const built = BUILT[path];
  if (built === undefined) {
    throw new Error(`no built page for ${path}: add it to src/pages and here`);
  }
  return withAssetUrls(built).replaceAll(MCP_URL_MARK, () => escapeHtml(mcpUrl));
}

/** The page for an address that doesn't exist, in one language. */
export function notFoundPage(language: Language): string {
  return withAssetUrls(NOT_FOUND[language]);
}
