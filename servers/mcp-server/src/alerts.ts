import { isActive } from "./sources/service-alerts.ts";
import { normalize } from "./util/text.ts";
import { toIsraelIso } from "./util/time.ts";
import type {
  InLanguageOptions,
  IsUpcomingOptions,
  EntityMatchesOptions,
  FormatAlertsOptions,
} from "./alerts.types.ts";
import type { GtfsStatic } from "./sources/gtfs-static.ts";
import type { InformedEntity, ServiceAlert } from "./sources/service-alerts.types.ts";
import type { JsonObject } from "./service.types.ts";

/** At most this many affected lines and stops are listed per alert. */
const AFFECTS_LIMIT = 20;

/** Drop undefined fields. */
function compact(object: JsonObject): JsonObject {
  return Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined));
}

/** The text in one language, falling back to an untagged translation for Hebrew. */
function inLanguage({ text, language }: InLanguageOptions): string | undefined {
  return (
    text[language] ?? (language === "he" ? (text.default ?? Object.values(text)[0]) : undefined)
  );
}

/** The route an informed entity names, directly or through its trip. */
function routeIdOf(entity: InformedEntity): string | undefined {
  return entity.routeId ?? entity.tripRouteId;
}

/** True when the start of an alert is still ahead and none of its periods is current. */
function isUpcoming({ serviceAlert, at }: IsUpcomingOptions): boolean {
  return serviceAlert.activePeriods.some(
    (period) => period.start !== undefined && period.start > at,
  );
}

/**
 * Alerts from the MOT feed for the tool: filtered (every filter must match one
 * informed entity), with GTFS ids turned into stop codes, line numbers and
 * operator names.
 */
export class AlertFormatter {
  private readonly gtfs: GtfsStatic;

  constructor(gtfs: GtfsStatic) {
    this.gtfs = gtfs;
  }

  /** The operator of an entity: its own agency, else its route's. */
  private agencyIdOf(entity: InformedEntity): string | undefined {
    const routeId = routeIdOf(entity);
    return entity.agencyId ?? (routeId ? this.gtfs.getRoute(routeId)?.agencyId : undefined);
  }

  /** True when one entity satisfies every filter given. */
  private entityMatches({ entity, args }: EntityMatchesOptions): boolean {
    const routeId = routeIdOf(entity);
    const route = routeId ? this.gtfs.getRoute(routeId) : undefined;
    if (
      args.stop_code &&
      !(entity.stopId && this.gtfs.stopIds(args.stop_code).includes(entity.stopId))
    ) {
      return false;
    }
    if (args.line_ref && !(routeId && args.line_ref.split(",").includes(routeId))) {
      return false;
    }
    if (args.line && route?.shortName !== args.line.trim()) {
      return false;
    }
    if (args.operator) {
      const agencyId = this.agencyIdOf(entity);
      const wanted = normalize(args.operator);
      const name = normalize(this.gtfs.agencyName(agencyId) ?? "");
      if (agencyId !== args.operator.trim() && !(wanted && name.includes(wanted))) {
        return false;
      }
    }
    return true;
  }

  /** An informed entity as the model sees it. */
  private formatEntity(entity: InformedEntity): JsonObject {
    const routeId = routeIdOf(entity);
    const route = routeId ? this.gtfs.getRoute(routeId) : undefined;
    const stop = entity.stopId ? this.gtfs.stopsById.get(entity.stopId) : undefined;
    const agencyId = this.agencyIdOf(entity);
    return compact({
      line_ref: routeId,
      line_number: route?.shortName,
      to: route?.destinationName,
      mode: route?.mode,
      operator: agencyId === undefined ? undefined : (this.gtfs.agencyName(agencyId) ?? agencyId),
      stop_code: stop?.code ?? entity.stopId,
      stop_name: stop?.name,
      trip_id: entity.tripId,
    });
  }

  /** One alert as the model sees it. */
  private formatAlert(serviceAlert: ServiceAlert): JsonObject {
    const affects = serviceAlert.informed.map((entity) => this.formatEntity(entity));
    const periods = serviceAlert.activePeriods.map((period) =>
      compact({
        from: period.start ? toIsraelIso(period.start) : undefined,
        until: period.end ? toIsraelIso(period.end) : undefined,
      }),
    );
    return compact({
      id: serviceAlert.id,
      header: inLanguage({ text: serviceAlert.header, language: "he" }),
      header_en: inLanguage({ text: serviceAlert.header, language: "en" }),
      header_ar: inLanguage({ text: serviceAlert.header, language: "ar" }),
      description: inLanguage({ text: serviceAlert.description, language: "he" }),
      description_en: inLanguage({ text: serviceAlert.description, language: "en" }),
      description_ar: inLanguage({ text: serviceAlert.description, language: "ar" }),
      cause: serviceAlert.cause,
      effect: serviceAlert.effect,
      active: periods.length ? periods : undefined,
      url:
        inLanguage({ text: serviceAlert.url, language: "he" }) ??
        inLanguage({ text: serviceAlert.url, language: "en" }),
      affects: affects.slice(0, AFFECTS_LIMIT),
      affects_total: affects.length > AFFECTS_LIMIT ? affects.length : undefined,
    });
  }

  /** The alerts that are current (and upcoming, if asked) and match the filters. */
  format({ alerts, args, at }: FormatAlertsOptions): JsonObject[] {
    const filtered = Boolean(args.stop_code || args.line_ref || args.line || args.operator);
    return alerts
      .filter(
        (serviceAlert) =>
          isActive({ serviceAlert, at }) ||
          (args.include_upcoming === true && isUpcoming({ serviceAlert, at })),
      )
      .filter(
        (serviceAlert) =>
          !filtered || serviceAlert.informed.some((entity) => this.entityMatches({ entity, args })),
      )
      .slice(0, args.limit ?? 30)
      .map((serviceAlert) => this.formatAlert(serviceAlert));
  }
}
