import { HttpError } from "../util/http.ts";
import { fieldText, readFields } from "../util/protobuf.ts";
import type { ProtoField } from "../util/protobuf.types.ts";
import type {
  InformedEntity,
  ServiceAlert,
  ServiceAlertsFeed,
  ServiceAlertsOptions,
  TranslatedText,
} from "./service-alerts.types.ts";

/** GTFS-Realtime Alert.Cause values, by number. */
const CAUSES: Readonly<Record<number, string>> = {
  1: "unknown_cause",
  2: "other_cause",
  3: "technical_problem",
  4: "strike",
  5: "demonstration",
  6: "accident",
  7: "holiday",
  8: "weather",
  9: "maintenance",
  10: "construction",
  11: "police_activity",
  12: "medical_emergency",
};

/** GTFS-Realtime Alert.Effect values, by number. */
const EFFECTS: Readonly<Record<number, string>> = {
  1: "no_service",
  2: "reduced_service",
  3: "significant_delays",
  4: "detour",
  5: "additional_service",
  6: "modified_service",
  7: "other_effect",
  8: "unknown_effect",
  9: "stop_moved",
  10: "no_effect",
  11: "accessibility_issue",
};

/** The fields of a message with this field number. */
function all(fields: ProtoField[], number: number): ProtoField[] {
  return fields.filter((field) => field.field === number);
}

/** The text of the first field with this number. */
function text(fields: ProtoField[], number: number): string | undefined {
  const [field] = all(fields, number);
  return field ? fieldText(field) : undefined;
}

/** The varint of the first field with this number, as a number. */
function int(fields: ProtoField[], number: number): number | undefined {
  const varint = all(fields, number)[0]?.varint;
  return varint === undefined ? undefined : Number(varint);
}

/** A POSIX-seconds varint as a Date; 0 or absent is open-ended. */
function instant(fields: ProtoField[], number: number): Date | undefined {
  const seconds = int(fields, number);
  return seconds ? new Date(seconds * 1000) : undefined;
}

/** TranslatedString { repeated Translation translation = 1 { text = 1; language = 2 } }. */
function translated(fields: ProtoField[], number: number): TranslatedText {
  const result: TranslatedText = {};
  const [message] = all(fields, number);
  for (const translation of message?.bytes ? all(readFields(message.bytes), 1) : []) {
    const parts = translation.bytes ? readFields(translation.bytes) : [];
    const value = text(parts, 1);
    if (value) {
      result[(text(parts, 2) ?? "").toLowerCase() || "default"] = value;
    }
  }
  return result;
}

/** EntitySelector { agency_id = 1; route_id = 2; route_type = 3; trip = 4 { trip_id = 1; route_id = 5 }; stop_id = 5 }. */
function informedEntity(bytes: Uint8Array): InformedEntity {
  const fields = readFields(bytes);
  const trip = all(fields, 4)[0]?.bytes;
  const tripFields = trip ? readFields(trip) : [];
  return {
    agencyId: text(fields, 1),
    routeId: text(fields, 2),
    routeType: int(fields, 3),
    stopId: text(fields, 5),
    tripId: text(tripFields, 1),
    tripRouteId: text(tripFields, 5),
  };
}

/**
 * Alert { active_period = 1 (TimeRange { start = 1; end = 2 }); informed_entity = 5;
 * cause = 6; effect = 7; url = 8; header_text = 10; description_text = 11 }.
 */
function alert(id: string, bytes: Uint8Array): ServiceAlert {
  const fields = readFields(bytes);
  const cause = int(fields, 6);
  const effect = int(fields, 7);
  return {
    id,
    activePeriods: all(fields, 1).map((period) => {
      const range = period.bytes ? readFields(period.bytes) : [];
      return { start: instant(range, 1), end: instant(range, 2) };
    }),
    informed: all(fields, 5).flatMap((entity) =>
      entity.bytes ? [informedEntity(entity.bytes)] : [],
    ),
    cause: cause === undefined ? undefined : (CAUSES[cause] ?? `cause_${cause}`),
    effect: effect === undefined ? undefined : (EFFECTS[effect] ?? `effect_${effect}`),
    url: translated(fields, 8),
    header: translated(fields, 10),
    description: translated(fields, 11),
  };
}

/**
 * Decode a GTFS-Realtime FeedMessage (header = 1 { timestamp = 3 }; entity = 2
 * { id = 1; is_deleted = 2; alert = 5 }) into its service alerts. The MOT feed
 * follows the standard schema; entities without an alert are skipped.
 */
export function decodeServiceAlerts(bytes: Uint8Array): ServiceAlertsFeed {
  const feed = readFields(bytes);
  const header = all(feed, 1)[0]?.bytes;
  const alerts: ServiceAlert[] = [];
  for (const entity of all(feed, 2)) {
    const fields = entity.bytes ? readFields(entity.bytes) : [];
    const body = all(fields, 5)[0]?.bytes;
    if (body && int(fields, 2) !== 1) {
      alerts.push(alert(text(fields, 1) ?? String(alerts.length), body));
    }
  }
  return { timestamp: header ? instant(readFields(header), 3) : undefined, alerts };
}

/** True when an alert applies at the instant (no periods: always). */
export function isActive(serviceAlert: ServiceAlert, at: Date): boolean {
  return (
    serviceAlert.activePeriods.length === 0 ||
    serviceAlert.activePeriods.some(
      (period) => (!period.start || period.start <= at) && (!period.end || period.end > at),
    )
  );
}

/**
 * The MOT service-alerts feed (GTFS-Realtime protobuf). It needs the MOT
 * developer key, sent as the `Key` query parameter like SIRI's. A fetched copy
 * is kept for `cacheSeconds`, and concurrent callers share one request.
 */
export class ServiceAlertsClient {
  private readonly options: ServiceAlertsOptions;
  private cached?: { feed: ServiceAlertsFeed; fetchedAt: number };
  private inFlight?: Promise<ServiceAlertsFeed>;

  constructor(options: ServiceAlertsOptions) {
    this.options = options;
  }

  /** The current alerts, from cache when fresh. */
  async get(): Promise<ServiceAlertsFeed> {
    if (this.cached && Date.now() - this.cached.fetchedAt < this.options.cacheSeconds * 1000) {
      return this.cached.feed;
    }
    this.inFlight ??= this.fetchFeed();
    try {
      return await this.inFlight;
    } finally {
      this.inFlight = undefined;
    }
  }

  /** Download and decode the feed. */
  private async fetchFeed(): Promise<ServiceAlertsFeed> {
    const url = new URL(this.options.url);
    url.searchParams.set("Key", this.options.key);
    const response = await fetch(url, { signal: AbortSignal.timeout(20_000) });
    if (!response.ok) {
      throw new HttpError(response.status, url.origin + url.pathname, await response.text());
    }
    const feed = decodeServiceAlerts(new Uint8Array(await response.arrayBuffer()));
    this.cached = { feed, fetchedAt: Date.now() };
    return feed;
  }
}
