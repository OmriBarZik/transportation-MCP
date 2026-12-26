import TRANSIT_VIEW_HTML from "./transit-view.html" with { type: "text" };
import { colorCss, fontFaceCss, loadFonts } from "@transit/brand";
import type { ReadResourceResult, Resource } from "@modelcontextprotocol/sdk/types.js";

/** MIME type of an MCP Apps view (SEP-1865, `io.modelcontextprotocol/ui`). */
export const MCP_APP_MIME_TYPE = "text/html;profile=mcp-app";

const TILES = "https://tile.openstreetmap.org";
/** Where the page keeps its `@font-face` rules: filled in when the website's address is known. */
const FONTS_MARK = "/* @font-face */";
/** Where the page keeps the website's colours, light and dark (by the host's theme). */
const COLORS_MARK = "/* @colors */";
const fonts = await loadFonts();

/** A CSS comment, except the two marks the page fills in. */
const CSS_COMMENT = /\/\*(?! @font-face \*\/| @colors \*\/)[\s\S]*?\*\//g;

/** HTML without its indentation. */
function outdent(text: string): string {
  return text.replace(/\n\s+/g, "\n");
}

/**
 * The page as sent: its script and styles minified in this process (no build
 * step, no child process), with comments and indentation gone. About two
 * thirds of the source size; the source stays readable.
 */
function minifyPage(html: string): string {
  const scriptStart = html.indexOf("<script>") + "<script>".length;
  const scriptEnd = html.indexOf("</script>");
  const script = new Bun.Transpiler({ loader: "js", minifyWhitespace: true }).transformSync(
    html.slice(scriptStart, scriptEnd),
  );
  const styleStart = html.indexOf("<style>") + "<style>".length;
  const styleEnd = html.indexOf("</style>");
  const style = html
    .slice(styleStart, styleEnd)
    .replace(CSS_COMMENT, "")
    .replace(/\s+/g, " ")
    .replace(/\s*([{};,])\s*/g, "$1")
    .replace(/:\s+/g, ":")
    .trim();
  return [
    outdent(html.slice(0, styleStart)),
    style,
    outdent(html.slice(styleEnd, scriptStart)),
    script,
    outdent(html.slice(scriptEnd)),
  ].join("");
}

const PAGE = minifyPage(TRANSIT_VIEW_HTML);

export const TRANSIT_VIEW_URI = "ui://israel-transit/transit-view.html";

/**
 * The resource meta every host reads: a host-drawn border, and the only outside
 * origins the page may load from: OpenStreetMap tiles (images) and, when known,
 * the website, for its fonts.
 */
function viewMeta(siteOrigin: string | undefined): Resource["_meta"] {
  const resourceDomains = siteOrigin === undefined ? [TILES] : [TILES, siteOrigin];
  return { ui: { prefersBorder: true, csp: { resourceDomains } } };
}

/**
 * The timetable and map view, one self-contained page whose only outside
 * requests are map tiles and the website's fonts. MCP Apps hosts, MCP-UI hosts
 * (@mcp-ui implements MCP Apps) and Codex render it next to a tool result.
 */
export function transitViewResource(siteOrigin: string | undefined): Resource {
  return {
    uri: TRANSIT_VIEW_URI,
    name: "transit-view",
    title: "Timetable and map",
    description:
      "Timetables, live arrivals and a map of stops, lines and vehicles for tool results",
    mimeType: MCP_APP_MIME_TYPE,
    _meta: viewMeta(siteOrigin),
  };
}

/**
 * The view's page, in the website's colours: with the website's fonts when its
 * address is known, else in the app's own font.
 */
export function transitViewHtml(siteOrigin: string | undefined): string {
  const faces = siteOrigin === undefined ? "" : fontFaceCss({ origin: siteOrigin, fonts });
  return PAGE.replace(FONTS_MARK, faces).replace(COLORS_MARK, colorCss({ dark: "attribute" }));
}

/** `resources/read` for the view. */
export function readTransitView(siteOrigin: string | undefined): ReadResourceResult {
  return {
    contents: [
      {
        uri: TRANSIT_VIEW_URI,
        mimeType: MCP_APP_MIME_TYPE,
        text: transitViewHtml(siteOrigin),
        _meta: viewMeta(siteOrigin),
      },
    ],
  };
}

/**
 * Tool `_meta` that links a tool to the view: `ui.resourceUri` (MCP Apps,
 * which MCP-UI and Codex read) and `openai/outputTemplate` (the Apps SDK key
 * that older ChatGPT and Codex builds read). Other clients ignore it.
 */
export const VIEW_TOOL_META = {
  ui: { resourceUri: TRANSIT_VIEW_URI },
  "openai/outputTemplate": TRANSIT_VIEW_URI,
};

/**
 * Tool `_meta` of a tool only the view calls (MCP Apps visibility "app"): hosts
 * keep it out of the model's tool list and draw no view for it, since the
 * view that called it gets the result itself.
 */
export const APP_ONLY_TOOL_META = { ui: { visibility: ["app"] } };
