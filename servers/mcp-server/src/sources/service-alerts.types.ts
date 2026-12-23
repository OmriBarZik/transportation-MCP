import type { ProtoField } from "../util/protobuf.types.ts";

/** A text in several languages (GTFS-RT TranslatedString), keyed by language code ("he", "en", "ar"). */
export type TranslatedText = Record<string, string>;

/** What an alert applies to (GTFS-RT EntitySelector); ids are GTFS ids from the static feed. */
export type InformedEntity = {
  agencyId?: string;
  routeId?: string;
  routeType?: number;
  stopId?: string;
  tripId?: string;
  /** For a trip selector: the trip's route. */
  tripRouteId?: string;
};

/** One service alert. */
export type ServiceAlert = {
  id: string;
  /** When it applies: [start, end] instants; either end may be open. Empty: always. */
  activePeriods: { start?: Date; end?: Date }[];
  informed: InformedEntity[];
  cause?: string;
  effect?: string;
  url: TranslatedText;
  header: TranslatedText;
  description: TranslatedText;
};

/** A decoded alerts feed. */
export type ServiceAlertsFeed = { timestamp?: Date; alerts: ServiceAlert[] };

/** Where the alerts feed is and how long a fetched copy is kept. */
export type ServiceAlertsOptions = { url: string; key: string; cacheSeconds: number };

export type ProtoFieldOptions = { fields: ProtoField[]; number: number };

export type ParseAlertOptions = { id: string; bytes: Uint8Array };

export type IsActiveOptions = { serviceAlert: ServiceAlert; at: Date };
