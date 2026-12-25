import { expect, test } from "bun:test";
import { HSTS_VALUE, secure, withHsts } from "../src/index.ts";

test("withHsts sets HSTS for a year, for this host only", () => {
  const response = withHsts(new Response("hi", { headers: { "X-Kept": "1" } }));
  expect(response.headers.get("strict-transport-security")).toBe("max-age=31536000");
  expect(HSTS_VALUE).not.toContain("includeSubDomains");
  expect(HSTS_VALUE).not.toContain("preload");
  expect(response.headers.get("x-kept")).toBe("1");
});

test("withHsts copies a response whose headers can't change", async () => {
  const response = withHsts(Response.redirect("https://example.com/", 302));
  expect(response.status).toBe(302);
  expect(response.headers.get("location")).toBe("https://example.com/");
  expect(response.headers.get("strict-transport-security")).toBe(HSTS_VALUE);
  await response.text();
});

test("secure adds HSTS to what a sync or async handler answers", async () => {
  const sync = secure((name: string) => new Response(name));
  const later = secure(async () => await Promise.resolve(new Response(null, { status: 204 })));
  const first = await sync("stop");
  expect(await first.text()).toBe("stop");
  expect(first.headers.get("strict-transport-security")).toBe(HSTS_VALUE);
  expect((await later()).headers.get("strict-transport-security")).toBe(HSTS_VALUE);
});
