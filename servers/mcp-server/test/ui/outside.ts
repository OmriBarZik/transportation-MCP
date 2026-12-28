import { loadFonts } from "@transit/brand";
import { HttpResponse, getResponse, http } from "msw";
import { AsyncLocalStorage } from "node:async_hooks";
import { FEED, STRIDE_LINES, curlbusAnswer } from "./world.ts";
import type { HttpHandler, StrictRequest } from "msw";
import type { BreakDownProps, OutsideState } from "./outside.types.ts";

/** Where the server under test finds each service: the real addresses, or made-up ones of ours. */
export const FEED_URL = "https://gtfs.mot.gov.il/gtfsfiles/israel-public-transportation.zip";
export const CURLBUS_URL = "http://curlbus-relay.test";
export const STRIDE_URL = "https://open-bus-stride-api.hasadna.org.il";
export const SITE_URL = "https://transit.test";
export const TILES_URL = "https://tile.openstreetmap.org";

/** A grey 1 by 1 PNG, for every map tile. */
const TILE = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGM4AwAAzgDN1GaQsAAAAABJRU5ErkJggg==",
  "base64",
);
const fonts = await loadFonts();
/** The mocks of the test whose server code is running: requests and timers it starts keep them. */
const running = new AsyncLocalStorage<Outside>();

/** The timetable file, or the part of it a Range header asks for. */
function feedPart(request: StrictRequest<never>): Response {
  const [, from, to] = /bytes=(\d+)-(\d+)/.exec(request.headers.get("range") ?? "") ?? [];
  if (from === undefined || to === undefined) {
    return new HttpResponse(null, { status: 416 });
  }
  const end = Math.min(Number(to), FEED.length - 1);
  return HttpResponse.arrayBuffer(new Uint8Array(FEED.subarray(Number(from), end + 1)).buffer, {
    status: 206,
    headers: { "Content-Range": `bytes ${from}-${end}/${FEED.length}` },
  });
}

/** The numbers in a comma-separated query parameter. */
function numbersIn(value: string | null): number[] {
  return (value ?? "").split(",").map(Number);
}

/** MSW's handlers for every service the server and the view call, answering from `state`. */
function serviceHandlers(state: OutsideState): HttpHandler[] {
  return [
    http.head(
      FEED_URL,
      () =>
        new HttpResponse(null, {
          headers: {
            "Content-Length": String(FEED.length),
            "Last-Modified": "Wed, 16 Dec 2026 02:00:00 GMT",
          },
        }),
    ),
    http.get<never, never>(FEED_URL, ({ request }) => feedPart(request)),
    http.get<{ code: string }>(`${CURLBUS_URL}/stops/:code`, ({ params: { code } }) =>
      HttpResponse.json(curlbusAnswer({ stopCode: code, arrivals: state.arrivals[code] ?? [] })),
    ),
    http.get(`${STRIDE_URL}/siri_routes/list`, ({ request }) => {
      const asked = numbersIn(new URL(request.url).searchParams.get("line_refs"));
      return HttpResponse.json(STRIDE_LINES.filter((line) => asked.includes(line.line_ref)));
    }),
    http.get(`${STRIDE_URL}/siri_vehicle_locations/list`, ({ request }) => {
      const query = new URL(request.url).searchParams;
      const ids = numbersIn(query.get("siri_routes__ids"));
      const lines = STRIDE_LINES.filter((line) => ids.includes(line.id));
      return HttpResponse.json(
        state.buses.filter(
          (bus) =>
            lines.some((line) => line.line_ref === bus.siri_route__line_ref) &&
            bus.recorded_at_time >= String(query.get("recorded_at_time_from")) &&
            bus.recorded_at_time <= String(query.get("recorded_at_time_to")),
        ),
      );
    }),
    http.get(`${TILES_URL}/:zoom/:column/:row.png`, () =>
      HttpResponse.arrayBuffer(new Uint8Array(TILE).buffer, {
        headers: { "Content-Type": "image/png" },
      }),
    ),
    http.get<{ hash: string; file: string }>(`${SITE_URL}/assets/:hash/:file`, ({ params }) => {
      const font = fonts.get(params.file);
      return font?.hash === params.hash
        ? HttpResponse.arrayBuffer(new Uint8Array(font.body).buffer, {
            headers: { "Content-Type": "font/woff2", "Access-Control-Allow-Origin": "*" },
          })
        : new HttpResponse(null, { status: 404 });
    }),
  ];
}

/**
 * Everything outside the test: MSW's handlers answer each request, whether the
 * MCP server makes it (its `fetch`) or Chrome does (chat-app.ts passes those on).
 * Nothing goes to the network, and a request no handler knows is refused and
 * kept in `unmocked`, for the test to fail on.
 *
 * MSW's own `setupServer` can't do this here: since version 3 it listens to
 * Node's sockets, which Bun's `fetch` doesn't use, and it never sees Chrome's
 * requests. `getResponse` is MSW's public way to ask its handlers directly.
 */
export class Outside {
  readonly state: OutsideState = { arrivals: {}, buses: [] };
  /** Every address asked for, in order. */
  readonly asked: string[] = [];
  /** Requests no handler answered. */
  readonly unmocked: string[] = [];
  private handlers: HttpHandler[] = serviceHandlers(this.state);

  /** Add handlers that win over the ones before them, until the test ends. */
  use(...handlers: HttpHandler[]): void {
    this.handlers = [...handlers, ...this.handlers];
  }

  /** Make every call to a service fail with this status, until the function it gives back is called. */
  breakDown({ url, status }: BreakDownProps): () => void {
    let isDown = true;
    // A handler that answers nothing leaves the request to the ones after it.
    this.use(http.all(`${url}/*`, () => (isDown ? new HttpResponse(null, { status }) : undefined)));
    return () => {
      isDown = false;
    };
  }

  /** The addresses asked for that start with this. */
  askedOf(prefix: string): string[] {
    return this.asked.filter((url) => url.startsWith(prefix));
  }

  /** The mocked answer; undefined when the request fails, as without a network. */
  async answer(request: Request): Promise<Response | undefined> {
    this.asked.push(request.url);
    const response = await getResponse(this.handlers, request);
    if (!response) {
      this.unmocked.push(`${request.method} ${request.url}`);
    }
    return response?.type === "error" ? undefined : response;
  }

  /** Run the server's code with every `fetch` it makes, then or later, answered from here. */
  async run<Result>(serverCode: () => Promise<Result>): Promise<Result> {
    return await running.run(this, serverCode);
  }
}

/** Answer a `fetch` of the server's from the mocks of the test it belongs to. */
async function mockedFetch(...[input, init]: Parameters<typeof fetch>): Promise<Response> {
  const request =
    input instanceof Request ? new Request(input, init) : new Request(String(input), init);
  const response = await running.getStore()?.answer(request);
  if (!response) {
    throw new TypeError(`No answer from ${request.url}`);
  }
  return response;
}

// Never put back: a request the server makes after its test ended must not go out either.
globalThis.fetch = Object.assign(mockedFetch, { preconnect: fetch.preconnect });
