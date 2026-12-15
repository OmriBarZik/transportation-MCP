/**
 * Static GTFS data from the Israeli Ministry of Transport (MOT).
 *
 * Source: https://gtfs.mot.gov.il/gtfsfiles/israel-public-transportation.zip
 * (updated nightly). This is the same feed Moovit, Google Maps, Waze/Moovit
 * transit, HopOn and every other journey planner in Israel is built on.
 *
 * Only the small tables are downloaded (via HTTP Range requests) and cached
 * on disk: agency, routes, stops, translations. Time-dependent data
 * (trips / stop_times) is queried on demand from the Open Bus Stride API,
 * which hosts the very same MOT GTFS in a queryable database.
 */
import { mkdir, readFile, stat, writeFile, rename } from "node:fs/promises";
import { join } from "node:path";
import { RemoteZip } from "./zip-range.js";
import { parseCsv } from "../util/csv.js";
import { normalize, tokens } from "../util/text.js";
import { haversine } from "../util/geo.js";

export const GTFS_FILES = ["agency.txt", "routes.txt", "stops.txt", "translations.txt"] as const;
type GtfsFile = (typeof GTFS_FILES)[number];

export interface Agency {
  id: string;
  name: string;
  nameEn?: string;
  url: string;
  phone: string;
}

export interface Stop {
  id: string;
  code: string;
  name: string;
  nameEn?: string;
  nameAr?: string;
  street?: string;
  city?: string;
  cityEn?: string;
  platform?: string;
  floor?: string;
  lat: number;
  lon: number;
  locationType: number;
  parentStation?: string;
  zoneId?: string;
}

/** English names of operators (the MOT translations table lacks most of them). */
const OPERATOR_EN: Record<string, string> = {
  "2": "Israel Railways", "3": "Egged", "4": "Electra Afikim Transportation", "5": "Dan",
  "7": "Nesiot VeTayarut", "8": "GB Tours", "14": "Nativ Express", "15": "Metropoline", "16": "Superbus",
  "18": "Kavim", "20": "Carmelit", "21": "Kfir (Jerusalem Light Rail)", "22": "Tevel (Tel Aviv Light Rail)", "23": "Galim",
  "25": "Electra Afikim", "31": "Dan BaDarom", "32": "Dan Be'er Sheva", "33": "Cable Express", "34": "Tnufa",
  "35": "Beit Shemesh Express", "37": "Extra", "38": "Extra Jerusalem", "39": "Dan Netivim", "40": "United Tours",
};

export const ROUTE_TYPES: Record<string, string> = {
  "0": "light_rail",
  "1": "subway",
  "2": "rail",
  "3": "bus",
  "4": "ferry",
  "5": "cable_car",
  "6": "aerial_lift",
  "7": "funicular",
  "8": "share_taxi",
  "715": "demand_responsive",
};

export interface Route {
  /** route_id — identical to SIRI LineRef ("line_ref" in Open Bus). */
  id: string;
  agencyId: string;
  /** Public line number ("signage"). For trains this is the train number. */
  shortName: string;
  longName: string;
  /** route_desc, e.g. "10347-1-#" = <makat (official line id)>-<direction>-<alternative>. */
  desc: string;
  makat?: string;
  direction?: string;
  alternative?: string;
  originName?: string;
  originCity?: string;
  destinationName?: string;
  destinationCity?: string;
  type: string;
  mode: string;
}

/** Parse "ORIGIN-CITY<->DEST-CITY-1#" route long names used in the MOT feed. */
export function parseRouteLongName(longName: string): Partial<Route> {
  const [left, rightRaw] = longName.split("<->");
  if (!rightRaw) return {};
  const right = rightRaw.replace(/-\d+[^-]*$/, "");
  const split = (s: string) => {
    const i = s.lastIndexOf("-");
    return i > 0 ? { name: s.slice(0, i).trim(), city: s.slice(i + 1).trim() } : { name: s.trim(), city: undefined };
  };
  const o = split(left);
  const d = split(right);
  return { originName: o.name, originCity: o.city, destinationName: d.name, destinationCity: d.city };
}

function parseStopDesc(desc: string): { street?: string; city?: string; platform?: string; floor?: string } {
  // "רחוב: בן יהודה 74 עיר: כפר סבא רציף:  קומה: "
  const m = desc.match(/רחוב:(.*?)עיר:(.*?)רציף:(.*?)קומה:(.*)$/);
  if (!m) return {};
  const clean = (s: string) => s.trim() || undefined;
  return { street: clean(m[1]), city: clean(m[2]), platform: clean(m[3]), floor: clean(m[4]) };
}

export interface StopSearchResult extends Stop {
  distanceMeters?: number;
  score?: number;
}

export class GtfsStatic {
  agencies = new Map<string, Agency>();
  stops: Stop[] = [];
  stopsByCode = new Map<string, Stop>();
  stopsById = new Map<string, Stop>();
  routes = new Map<string, Route>();
  /** Hebrew text -> { EN, AR } */
  translations = new Map<string, Record<string, string>>();
  loadedAt?: Date;
  feedDate?: Date;

  private searchIndex: { stop: Stop; text: string }[] = [];
  private loading?: Promise<void>;

  constructor(
    private readonly opts: { url: string; cacheDir: string; maxAgeHours: number },
    private readonly log: (msg: string) => void = () => {},
  ) {}

  /** Ensure data is loaded (downloads on first use; refreshes when stale). */
  async ensureLoaded(): Promise<void> {
    const stale =
      this.loadedAt && Date.now() - this.loadedAt.getTime() > this.opts.maxAgeHours * 3600_000;
    if (this.loadedAt && !stale) return;
    if (!this.loading) {
      this.loading = this.load(!!stale).finally(() => (this.loading = undefined));
    }
    if (this.loadedAt && stale) {
      // Serve the stale copy while refreshing in the background.
      this.loading.catch((e) => this.log(`GTFS refresh failed: ${e.message}`));
      return;
    }
    await this.loading;
  }

  private async load(forceCheck: boolean): Promise<void> {
    const files = await this.fetchFiles(forceCheck);
    this.ingest(files);
    this.loadedAt = new Date();
  }

  private async fetchFiles(forceCheck: boolean): Promise<Record<GtfsFile, string>> {
    const dir = this.opts.cacheDir;
    await mkdir(dir, { recursive: true });
    const metaPath = join(dir, "meta.json");
    let fresh = false;
    try {
      const s = await stat(metaPath);
      fresh = !forceCheck && Date.now() - s.mtimeMs < this.opts.maxAgeHours * 3600_000;
      const meta = JSON.parse(await readFile(metaPath, "utf8"));
      if (meta.lastModified) this.feedDate = new Date(meta.lastModified);
    } catch {
      fresh = false;
    }

    const readCached = async () => {
      const out = {} as Record<GtfsFile, string>;
      for (const f of GTFS_FILES) out[f] = await readFile(join(dir, f), "utf8");
      return out;
    };

    if (fresh) {
      try {
        return await readCached();
      } catch {
        /* fall through to download */
      }
    }

    try {
      this.log(`Downloading GTFS tables from ${this.opts.url} ...`);
      const zip = new RemoteZip(this.opts.url);
      const out = {} as Record<GtfsFile, string>;
      for (const f of GTFS_FILES) {
        const buf = await zip.read(f);
        out[f] = buf.toString("utf8");
        const tmp = join(dir, `${f}.tmp`);
        await writeFile(tmp, buf);
        await rename(tmp, join(dir, f));
      }
      const lastModified = zip.lastModified ?? new Date().toISOString();
      this.feedDate = new Date(lastModified);
      await writeFile(metaPath, JSON.stringify({ source: this.opts.url, lastModified, downloadedAt: new Date().toISOString() }));
      this.log("GTFS tables downloaded.");
      return out;
    } catch (err) {
      this.log(`GTFS download failed (${(err as Error).message}); trying cached copy.`);
      return await readCached().catch(() => {
        throw new Error(
          `Could not download MOT GTFS data and no cached copy exists: ${(err as Error).message}`,
        );
      });
    }
  }

  /** Build in-memory indexes from raw CSV text (public for tests). */
  ingest(files: Record<GtfsFile, string>): void {
    this.translations.clear();
    for (const r of parseCsv(files["translations.txt"])) {
      // Old-style MOT translations: trans_id (Hebrew source text), lang, translation
      const key = r.trans_id ?? r.field_value;
      const lang = (r.lang ?? r.language ?? "").toUpperCase();
      if (!key || !lang) continue;
      let t = this.translations.get(key);
      if (!t) this.translations.set(key, (t = {}));
      t[lang] = r.translation;
    }
    const tr = (he: string | undefined, lang: string) => (he ? this.translations.get(he)?.[lang] : undefined);

    this.agencies.clear();
    for (const r of parseCsv(files["agency.txt"])) {
      this.agencies.set(r.agency_id, {
        id: r.agency_id,
        name: r.agency_name,
        nameEn: tr(r.agency_name, "EN") ?? OPERATOR_EN[r.agency_id],
        url: r.agency_url,
        phone: r.agency_phone,
      });
    }

    this.routes.clear();
    for (const r of parseCsv(files["routes.txt"])) {
      const [makat, direction, alternative] = (r.route_desc ?? "").split("-");
      const route: Route = {
        id: r.route_id,
        agencyId: r.agency_id,
        shortName: r.route_short_name || (r.route_type === "2" ? r.route_desc : ""),
        longName: r.route_long_name,
        desc: r.route_desc,
        makat: r.route_type === "2" ? undefined : makat,
        direction: r.route_type === "2" ? undefined : direction,
        alternative: r.route_type === "2" ? undefined : alternative,
        type: r.route_type,
        mode: ROUTE_TYPES[r.route_type] ?? "other",
        ...parseRouteLongName(r.route_long_name),
      };
      this.routes.set(route.id, route);
    }

    this.stops = [];
    this.stopsByCode.clear();
    this.stopsById.clear();
    this.searchIndex = [];
    for (const r of parseCsv(files["stops.txt"])) {
      const d = parseStopDesc(r.stop_desc ?? "");
      const stop: Stop = {
        id: r.stop_id,
        code: r.stop_code,
        name: r.stop_name,
        nameEn: tr(r.stop_name, "EN"),
        nameAr: tr(r.stop_name, "AR"),
        ...d,
        cityEn: tr(d.city, "EN"),
        lat: Number(r.stop_lat),
        lon: Number(r.stop_lon),
        locationType: Number(r.location_type || 0),
        parentStation: r.parent_station || undefined,
        zoneId: r.zone_id || undefined,
      };
      this.stops.push(stop);
      this.stopsById.set(stop.id, stop);
      if (stop.code) this.stopsByCode.set(stop.code, stop);
      this.searchIndex.push({
        stop,
        text: normalize([stop.name, stop.nameEn, stop.street, stop.city, stop.cityEn].filter(Boolean).join(" ")),
      });
    }
  }

  getStop(code: string): Stop | undefined {
    return this.stopsByCode.get(String(code).trim());
  }

  getRoute(id: string | number): Route | undefined {
    return this.routes.get(String(id));
  }

  agencyName(id: string | number | undefined): string | undefined {
    if (id === undefined) return undefined;
    const a = this.agencies.get(String(id));
    return a ? a.nameEn ? `${a.name} (${a.nameEn})` : a.name : undefined;
  }

  /**
   * Search stops by free text (Hebrew or English name / street / city), and/or
   * by proximity to a coordinate.
   */
  searchStops(q: {
    query?: string;
    city?: string;
    lat?: number;
    lon?: number;
    radiusMeters?: number;
    limit?: number;
  }): StopSearchResult[] {
    const limit = q.limit ?? 20;
    const qTokens = q.query ? tokens(q.query) : [];
    const cityNorm = q.city ? normalize(q.city) : undefined;
    const hasGeo = q.lat !== undefined && q.lon !== undefined;
    const radius = q.radiusMeters ?? (qTokens.length ? 2000 : 500);

    // Exact stop code match
    if (q.query && /^\d+$/.test(q.query.trim())) {
      const s = this.getStop(q.query.trim());
      if (s) return [{ ...s, score: 100 }];
    }

    const results: StopSearchResult[] = [];
    for (const { stop, text } of this.searchIndex) {
      if (cityNorm) {
        const c = normalize(`${stop.city ?? ""} ${stop.cityEn ?? ""}`);
        if (!c.includes(cityNorm)) continue;
      }
      let distance: number | undefined;
      if (hasGeo) {
        distance = haversine(q.lat!, q.lon!, stop.lat, stop.lon);
        if (distance > radius) continue;
      }
      let score = 0;
      if (qTokens.length) {
        let matched = 0;
        for (const t of qTokens) if (text.includes(t)) matched++;
        if (matched < qTokens.length) continue;
        score = 10;
        const nameNorm = normalize(stop.name);
        const full = normalize(q.query!);
        if (nameNorm === full) score += 20;
        else if (nameNorm.startsWith(full)) score += 10;
        else if (nameNorm.includes(full)) score += 5;
        // Prefer real stops/stations over entrances etc.
        if (stop.locationType === 1) score += 2;
      }
      results.push({ ...stop, distanceMeters: distance !== undefined ? Math.round(distance) : undefined, score });
    }
    results.sort((a, b) => {
      if (qTokens.length && b.score! !== a.score!) return b.score! - a.score!;
      if (a.distanceMeters !== undefined && b.distanceMeters !== undefined) return a.distanceMeters - b.distanceMeters;
      return a.name.localeCompare(b.name, "he");
    });
    return results.slice(0, limit);
  }

  /** Search lines (routes) by public number, operator, and/or free text. */
  searchRoutes(q: { lineNumber?: string; operator?: string; text?: string; mode?: string; limit?: number }): Route[] {
    const opNorm = q.operator ? normalize(q.operator) : undefined;
    const textTokens = q.text ? tokens(q.text) : [];
    const out: Route[] = [];
    for (const r of this.routes.values()) {
      if (q.lineNumber && r.shortName !== q.lineNumber.trim()) continue;
      if (q.mode && r.mode !== q.mode) continue;
      if (opNorm) {
        const a = this.agencies.get(r.agencyId);
        const names = normalize(`${a?.name ?? ""} ${a?.nameEn ?? ""} ${r.agencyId}`);
        if (!names.includes(opNorm) && r.agencyId !== q.operator) continue;
      }
      if (textTokens.length) {
        const t = normalize(
          [r.longName, this.translations.get(r.originName ?? "")?.EN, this.translations.get(r.destinationName ?? "")?.EN,
           this.translations.get(r.originCity ?? "")?.EN, this.translations.get(r.destinationCity ?? "")?.EN]
            .filter(Boolean)
            .join(" "),
        );
        if (!textTokens.every((tk) => t.includes(tk))) continue;
      }
      out.push(r);
    }
    out.sort((a, b) =>
      (a.makat ?? "").localeCompare(b.makat ?? "") ||
      (a.direction ?? "").localeCompare(b.direction ?? "") ||
      (a.alternative ?? "").localeCompare(b.alternative ?? ""),
    );
    return out.slice(0, q.limit ?? 50);
  }

  translate(he: string | undefined, lang = "EN"): string | undefined {
    return he ? this.translations.get(he)?.[lang] : undefined;
  }
}
