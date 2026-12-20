import { expect, test } from "bun:test";
import { readConfig } from "../src/config.ts";
import { escapeHtml, notFound, renderPage, siteRoutes } from "../src/site.ts";

const CONFIGURED = readConfig({
  SITE_PUBLIC_URL: "https://transit.example/",
  SITE_MCP_URL: "https://mcp.transit.example/mcp",
});

/** A server on a free port with these settings; stopped by the caller. */
function serveSite(config = CONFIGURED): ReturnType<typeof Bun.serve> {
  return Bun.serve({ hostname: "127.0.0.1", port: 0, routes: siteRoutes(config), fetch: notFound });
}

test("readConfig keeps the public addresses as settings, without a trailing slash", () => {
  expect(CONFIGURED.publicUrl).toBe("https://transit.example");
  expect(CONFIGURED.port).toBe(3002);
  expect(readConfig({}).publicUrl).toBeUndefined();
  expect(() => readConfig({ SITE_MCP_URL: 'javascript:alert("x")' })).toThrow("SITE_MCP_URL");
});

test("renderPage fills in the MCP address and absolute social preview links", () => {
  const page = renderPage(CONFIGURED, "he");
  expect(page).toContain('<html lang="he" dir="rtl">');
  expect(page).toContain(
    "claude mcp add --transport http israel-transit https://mcp.transit.example/mcp",
  );
  expect(page).toContain('<meta property="og:image" content="https://transit.example/og.jpg">');
  expect(page).toContain('<link rel="canonical" href="https://transit.example/">');
  expect(page).toContain('hreflang="en" href="https://transit.example/en"');
  expect(page).not.toContain("{{");
  expect(page).not.toContain("<script");
  const english = renderPage(CONFIGURED, "en");
  expect(english).toContain('<link rel="canonical" href="https://transit.example/en">');
  expect(english).toContain('url = "https://mcp.transit.example/mcp"');
});

test("renderPage works with no addresses set, and leaves out the source link", () => {
  const page = renderPage(readConfig({}), "en");
  expect(page).toContain("https://‹MCP server address›/mcp");
  expect(page).toContain('<meta property="og:image" content="/og.jpg">');
  expect(page).not.toContain("canonical");
  expect(page).not.toContain("Source code");
  const withSource = renderPage(
    readConfig({ SITE_SOURCE_URL: "https://code.example/transit" }),
    "en",
  );
  expect(withSource).toContain(
    '<a href="https://code.example/transit" rel="noopener">Source code</a>',
  );
});

test("escapeHtml escapes every character that could leave an attribute", () => {
  expect(escapeHtml(`"<a href='x'>&`)).toBe("&quot;&lt;a href=&#39;x&#39;&gt;&amp;");
});

test("site serves both pages, the assets and /health with security headers", async () => {
  const server = serveSite();
  try {
    const home = await fetch(new URL("/", server.url));
    expect(home.status).toBe(200);
    expect(home.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(home.headers.get("content-security-policy")).toContain("default-src 'none'");
    expect(home.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    expect(home.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await home.text()).toContain("mcp.transit.example");
    const english = await fetch(new URL("/en", server.url));
    expect(await english.text()).toContain('<html lang="en"');
    const image = await fetch(new URL("/og.jpg", server.url));
    expect(image.headers.get("content-type")).toBe("image/jpeg");
    const bytes = new Uint8Array(await image.arrayBuffer());
    expect([bytes[0], bytes[1]]).toEqual([0xff, 0xd8]);
    const css = await fetch(new URL("/site.css", server.url));
    expect(css.headers.get("content-type")).toBe("text/css; charset=utf-8");
    expect((await fetch(new URL("/health", server.url))).status).toBe(200);
    const head = await fetch(new URL("/", server.url), { method: "HEAD" });
    expect(head.status).toBe(200);
  } finally {
    await server.stop(true);
  }
});

test("site answers 404 for unknown paths and refuses other methods", async () => {
  const server = serveSite();
  try {
    const missing = await fetch(new URL("/mcp", server.url));
    expect(missing.status).toBe(404);
    expect(missing.headers.get("content-security-policy")).toContain("default-src 'none'");
    const post = await fetch(new URL("/", server.url), { method: "POST", body: "x" });
    expect(post.status).not.toBe(200);
  } finally {
    await server.stop(true);
  }
});
