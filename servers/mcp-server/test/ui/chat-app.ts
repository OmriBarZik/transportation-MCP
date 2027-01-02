import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { type } from "arktype";
import { expect, setSystemTime } from "bun:test";
import { http, HttpResponse } from "msw";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readConfig } from "../../src/config.ts";
import { errorMessage } from "../../src/errors.ts";
import { createServer } from "../../src/server.ts";
import { TransitService } from "../../src/service.ts";
import { GtfsStatic } from "../../src/sources/gtfs-static.ts";
import { GtfsTimetable } from "../../src/sources/gtfs-timetable.ts";
import { TRANSIT_VIEW_URI } from "../../src/ui/view.ts";
import { ProviderRests, useProviderRests } from "../../src/util/rest.ts";
import { CURLBUS_URL, FEED_URL, SITE_URL, STRIDE_URL } from "./outside.ts";
import { NOW } from "./world.ts";
import type {
  AnswerMcpProps,
  CdpProps,
  ChatAppProps,
  FeedSources,
  FindProps,
  OpenChatProps,
  PressProps,
  PressShapeProps,
  WaitUntilProps,
} from "./chat-app.types.ts";
import type { Outside } from "./outside.ts";

export const CHAT_URL = "https://chat.test";
const HOST_PAGE = await Bun.file(new URL("./chat-app.html", import.meta.url)).text();
const CLOCK = await Bun.file(new URL("./clock.js", import.meta.url)).text();
/**
 * No request of Chrome's reaches the network: the pages' requests are answered by
 * the mocks, and what Chrome asks for by itself (updates, early connections) finds
 * no address. With flags Bun also starts a Chrome of its own, never one already open.
 */
const CHROME_FLAGS = ["--no-proxy-server", "--host-resolver-rules=MAP * ~NOTFOUND"];
/** How long a test waits for something to show, in real time. Only a failing test waits this long. */
const PATIENCE_MS = 10_000;
/** The longest step the clock is moved by, so each refresh is answered before the next is due. */
const STEP_MS = 30_000;

const requestPaused = type({
  requestId: "string",
  request: {
    url: "string",
    method: "string",
    headers: "Record<string, string>",
    "postData?": "string",
  },
});
const thrownError = type({
  exceptionDetails: { text: "string", "exception?": { "description?": "string" } },
});
const logEntry = type({ entry: { source: "string", level: "string", text: "string" } });
const remoteObject = type({ result: { objectId: "string" } });
const axNodes = type({
  nodes: type({ "backendDOMNodeId?": "number", "name?": { "value?": "string" } }).array(),
});
const point = type({ x: "number", y: "number" });
const contentQuads = type({ quads: "number[][]" });
const viewResource = type({
  result: {
    contents: type({
      text: "string",
      _meta: { ui: { csp: { resourceDomains: "string[]" } } },
    }).array(),
  },
});

/** What Chrome sent with an event. */
function dataOf(event: Event): unknown {
  return event instanceof MessageEvent ? event.data : undefined;
}

let sources: Promise<FeedSources> | undefined;

/** The timetable, read once from the mocked feed for all the tests, through the server's own code. */
async function readFeed(): Promise<FeedSources> {
  const cacheDir = await mkdtemp(join(tmpdir(), "ui-tests-"));
  const source = { url: FEED_URL, maxAgeHours: 24, cacheDir };
  // The server builds the index in a Worker, whose requests can't be mocked; without one it's the same code.
  const timetable = new GtfsTimetable(source);
  const gtfs = new GtfsStatic(source);
  await gtfs.ensureLoaded();
  try {
    await timetable.ensureReady();
  } catch {
    // Not ready yet: that started the build.
    await timetable.waitForBuild();
  }
  return { gtfs, timetable };
}

/** The service under test, with its real sources: only the network is mocked. */
async function startService(): Promise<TransitService> {
  sources ??= readFeed();
  useProviderRests(new ProviderRests());
  return new TransitService({
    config: readConfig({
      CURLBUS_RELAY_URL: CURLBUS_URL,
      STRIDE_URL,
      GTFS_URL: FEED_URL,
      PUBLIC_SITE_URL: SITE_URL,
      // This cache counts real seconds, which the tests' clock doesn't move.
      REALTIME_CACHE_SECONDS: "0",
    }),
    ...(await sources),
    // No database file: platforms are learned only from the Ministry's live feed.
    platforms: null,
  });
}

/** Answer one MCP request over HTTP, as the server's /mcp does. */
async function answerMcp({ service, request }: AnswerMcpProps): Promise<Response> {
  const server = createServer({ service });
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  try {
    return await transport.handleRequest(request);
  } finally {
    await server.close();
  }
}

/** Ask the server for the view, and what it says the view may load. */
async function readView(service: TransitService): Promise<Response> {
  const answer = await answerMcp({
    service,
    request: new Request(`${CHAT_URL}/mcp`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "resources/read",
        params: { uri: TRANSIT_VIEW_URI },
      }),
    }),
  });
  const [{ text, _meta: meta }] = viewResource.assert(await answer.json()).result.contents;
  const from = meta.ui.csp.resourceDomains.join(" ");
  // The policy MCP Apps gives a view: its own inline code, and only the places its resource names.
  const policy = [
    "default-src 'none'",
    "script-src 'unsafe-inline'",
    `style-src 'unsafe-inline' ${from}`,
    `img-src data: ${from}`,
    `font-src ${from}`,
  ].join("; ");
  return HttpResponse.html(text, { headers: { "Content-Security-Policy": policy } });
}

/** What Chrome asks for, as a request MSW's handlers understand. */
function requestOf(paused: typeof requestPaused.infer): Request {
  const { url, method, headers, postData } = paused.request;
  return new Request(url, { method, headers, body: postData });
}

/** Text as it reads: one space between words, without the marks that keep times left to right. */
function readable(text: string): string {
  return text
    .replace(/[\u2066\u2068\u2069\u200b]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** The apps the running test opened. */
const openChats: ChatApp[] = [];

/**
 * A chat app showing the view, in Chrome: the real page in a frame, talking to
 * the real MCP server in this process (chat-app.html is the app's side). Every
 * request Chrome makes is answered by the test's `Outside`, never the network,
 * and time in both the server and the view stands still until `passTime`.
 */
export class ChatApp {
  /** Errors in the page, and what its content security policy blocked. */
  readonly errors: string[] = [];
  private readonly page: Bun.WebView;
  private readonly outside: Outside;
  /** The last command sent to Chrome: it takes one at a time. */
  private lastCommand: Promise<unknown> = Promise.resolve();
  private isClosed = false;

  private constructor({ page, outside }: ChatAppProps) {
    this.page = page;
    this.outside = outside;
  }

  /** Open the app as the model has just called the tool, and wait for its result to show. */
  static async open({
    outside,
    tool,
    args,
    locale = "en",
    width = 390,
    height = 844,
    displayModes = ["inline", "fullscreen"],
  }: OpenChatProps): Promise<ChatApp> {
    setSystemTime(NOW);
    const service = await outside.run(startService);
    const chat = JSON.stringify({ tool, args, locale, displayModes });
    outside.use(
      http.get(`${CHAT_URL}/`, () =>
        HttpResponse.html(HOST_PAGE.replace(/(id="chat">)[^<]*/, (_all, start) => start + chat)),
      ),
      http.get(`${CHAT_URL}/view`, async () => await readView(service)),
      http.post(
        `${CHAT_URL}/mcp`,
        async ({ request }) => await outside.run(async () => await answerMcp({ service, request })),
      ),
    );
    const app = new ChatApp({
      page: new Bun.WebView({ backend: { type: "chrome", argv: CHROME_FLAGS }, width, height }),
      outside,
    });
    openChats.push(app);
    await app.start();
    return app;
  }

  /** Take over Chrome's requests and the view's clock, then load the app. */
  async start(): Promise<void> {
    // A page must be open before Chrome takes commands for it.
    await this.page.navigate("about:blank");
    this.page.addEventListener("Fetch.requestPaused", (event) => {
      void this.answerOrNote(requestPaused.assert(dataOf(event)));
    });
    this.page.addEventListener("Runtime.exceptionThrown", (event) => {
      const { exceptionDetails: thrown } = thrownError.assert(dataOf(event));
      this.errors.push(thrown.exception?.description ?? thrown.text);
    });
    this.page.addEventListener("Log.entryAdded", (event) => {
      const { entry } = logEntry.assert(dataOf(event));
      if (entry.level === "error" && entry.source !== "network") {
        this.errors.push(entry.text);
      }
    });
    await this.command({ method: "Runtime.enable" });
    await this.command({ method: "Log.enable" });
    await this.command({ method: "Fetch.enable", params: { patterns: [{ urlPattern: "*" }] } });
    await this.command({
      method: "Page.addScriptToEvaluateOnNewDocument",
      params: {
        source: `window.testStart = ${NOW.getTime()};
${CLOCK}`,
      },
    });
    await this.page.navigate(`${CHAT_URL}/`);
    await this.waitUntil({
      what: "the tool's result",
      check: async () => !["", "…"].includes(await this.text()),
    });
  }

  /** Send Chrome a command, after the one before it: it refuses two at once. */
  private async command({ method, params }: CdpProps): Promise<unknown> {
    const before = this.lastCommand;
    const run = async (): Promise<unknown> => {
      await Promise.allSettled([before]);
      return await this.page.cdp(method, params);
    };
    const command = run();
    this.lastCommand = command;
    return await command;
  }

  /** Answer a request of Chrome's; one still open when the test ends has nobody left to answer. */
  private async answerOrNote(paused: typeof requestPaused.infer): Promise<void> {
    try {
      await this.answer(paused);
    } catch (error) {
      if (!this.isClosed) {
        this.errors.push(`${paused.request.url}: ${errorMessage(error)}`);
      }
    }
  }

  /** Answer one request of Chrome's from the mocks. */
  private async answer(paused: typeof requestPaused.infer): Promise<void> {
    const { requestId } = paused;
    const response = await this.outside.answer(requestOf(paused));
    if (!response) {
      await this.command({
        method: "Fetch.failRequest",
        params: { requestId, errorReason: "Failed" },
      });
      return;
    }
    const body = Buffer.from(await response.arrayBuffer());
    await this.command({
      method: "Fetch.fulfillRequest",
      params: {
        requestId,
        responseCode: response.status,
        responseHeaders: [...response.headers].map(([name, value]) => ({ name, value })),
        body: body.toString("base64"),
      },
    });
  }

  /** Run a script in the app's page; the view's window is `frames[0]`. */
  async evaluate(script: string): Promise<unknown> {
    return await this.page.evaluate(script);
  }

  /** Wait until this is so; fails with what the view shows instead. */
  async waitUntil({ what, check }: WaitUntilProps): Promise<void> {
    const until = performance.now() + PATIENCE_MS;
    while (!(await check())) {
      if (performance.now() > until) {
        throw new Error(`Waited for ${what}. The view shows: ${await this.text()}`);
      }
      await Bun.sleep(5);
    }
  }

  /** All the text in the view, hidden words for screen readers included. */
  async text(): Promise<string> {
    return readable(String(await this.evaluate('frames[0].document.body?.innerText ?? ""')));
  }

  /** Wait until the view shows this text. */
  async sees(expected: string | RegExp): Promise<void> {
    await this.waitUntil({
      what: `"${String(expected)}"`,
      check: async () => {
        const text = await this.text();
        return typeof expected === "string" ? text.includes(expected) : expected.test(text);
      },
    });
  }

  /** The names of what is on the page with this role, as a screen reader says them. */
  async names(role: FindProps["role"]): Promise<string[]> {
    return (await this.find(role)).map(({ name }) => name);
  }

  /** Chrome's handle to what an expression gives, for its other commands. */
  private async objectId(expression: string): Promise<string> {
    const { result } = remoteObject.assert(
      await this.command({ method: "Runtime.evaluate", params: { expression } }),
    );
    return result.objectId;
  }

  /** Everything on the page with this role, from Chrome's own accessibility tree. */
  private async find(role: FindProps["role"]): Promise<{ id: number; name: string }[]> {
    const { nodes } = axNodes.assert(
      await this.command({
        method: "Accessibility.queryAXTree",
        params: { objectId: await this.objectId("frames[0].document"), role },
      }),
    );
    return nodes.flatMap(({ backendDOMNodeId: id, name }) =>
      id === undefined ? [] : [{ id, name: readable(name?.value ?? "") }],
    );
  }

  /** Click what has this role and name, where a person would: in its middle, once it's in sight. */
  async press({ role = "button", name }: PressProps): Promise<void> {
    let id: number | undefined;
    await this.waitUntil({
      what: `a ${role} "${String(name)}"`,
      check: async () => {
        const found = (await this.find(role)).filter((node) =>
          typeof name === "string" ? node.name === name : name.test(node.name),
        );
        if (found.length > 1) {
          throw new Error(
            `${found.length} of ${role} "${String(name)}": ${found.map((node) => node.name).join("; ")}`,
          );
        }
        id = found[0]?.id;
        return id !== undefined;
      },
    });
    await this.evaluate("steady()");
    await this.command({ method: "DOM.scrollIntoViewIfNeeded", params: { backendNodeId: id } });
    const { quads } = contentQuads.assert(
      await this.command({ method: "DOM.getContentQuads", params: { backendNodeId: id } }),
    );
    const [[left, top, , , right, bottom]] = quads;
    await this.page.click((left + right) / 2, (top + bottom) / 2);
  }

  /** Press a key. */
  async key(name: Bun.WebView.VirtualKey): Promise<void> {
    await this.page.press(name);
  }

  /** Wait until what a screen reader calls this has the keyboard. */
  async hasFocus(name: string | RegExp): Promise<void> {
    await this.waitUntil({
      what: `the keyboard on "${String(name)}"`,
      check: async () => {
        const focused = await this.focused();
        return typeof name === "string" ? focused === name : name.test(focused);
      },
    });
  }

  /** The name of what has the keyboard; empty when an update takes it off the page meanwhile. */
  private async focused(): Promise<string> {
    const { nodes } = axNodes.assert(
      await this.command({
        method: "Accessibility.getPartialAXTree",
        params: {
          objectId: await this.objectId("frames[0].document.activeElement"),
          fetchRelatives: false,
        },
      }),
    );
    return readable(nodes[0]?.name?.value ?? "");
  }

  /** Click the middle of a shape drawn on the map, which has no name to find it by. */
  async pressShape({ selector, index }: PressShapeProps): Promise<void> {
    await this.evaluate("steady()");
    const shape = `[...frames[0].document.querySelectorAll(".map > svg " + ${JSON.stringify(selector)})].at(${index})`;
    const place = point.assert(
      await this.evaluate(`(() => {
        ${shape}.scrollIntoView({ block: "center" });
        const box = ${shape}.getBoundingClientRect();
        const around = frame.getBoundingClientRect();
        return { x: around.x + box.x + box.width / 2, y: around.y + box.y + box.height / 2 };
      })()`),
    );
    await this.page.click(place.x, place.y);
  }

  /** How tall the app made the view's frame, in pixels, once it stopped changing. */
  async frameHeight(): Promise<number> {
    await this.evaluate("steady()");
    return Number(await this.evaluate("frame.clientHeight"));
  }

  /** The links the view asked the app to open. */
  async openedLinks(): Promise<string[]> {
    return type("string[]").assert(await this.evaluate("heard.links"));
  }

  /** What the view last told the model it shows. */
  async toldModel(): Promise<string> {
    return String(await this.evaluate('heard.model.at(-1) ?? ""'));
  }

  /** Move the time on, for the server and the view, letting each refresh on the way be answered. */
  async passTime(ms: number): Promise<void> {
    for (let left = ms; left > 0; left -= STEP_MS) {
      const step = Math.min(left, STEP_MS);
      setSystemTime(new Date(Date.now() + step));
      await this.evaluate(`frames[0].passTime(${step})`);
      await this.waitUntil({
        what: "the server's answers",
        check: async () =>
          (await this.evaluate(
            "new Promise((resolve) => requestAnimationFrame(() => setTimeout(() => resolve(waiting === 0))))",
          )) === true,
      });
    }
  }

  /** Close the app; what it should never do, whatever a test is about, comes back as problems. */
  async close(): Promise<string[]> {
    const isWide = await this.evaluate(
      "frames[0].document.documentElement.scrollWidth > frames[0].innerWidth",
    );
    this.isClosed = true;
    this.page.close();
    return [
      ...this.errors,
      ...this.outside.unmocked.map((request) => `not mocked: ${request}`),
      ...(isWide ? ["the view scrolls sideways"] : []),
    ];
  }
}

/**
 * After each test: close what it opened, and fail it for an error in the page, a
 * request without a mock or a view too wide. The clock stays where it is, for
 * what the server may still be doing; the next test sets it.
 */
export async function closeChats(): Promise<void> {
  const problems = await Promise.all(openChats.splice(0).map(async (app) => await app.close()));
  expect(problems.flat()).toEqual([]);
}
