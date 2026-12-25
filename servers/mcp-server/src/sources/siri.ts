import { fetchJson } from "../util/http.ts";
import { parseTimestamp } from "../util/time.ts";
import type {
  RealtimeProvider,
  StopMonitoringResult,
  StopVisit,
  GetStopVisitsProps,
} from "./realtime.types.ts";
import type {
  AtProps,
  SiriJson,
  SiriObject,
  ToStopVisitProps,
  ParseSiriStopMonitoringProps,
  MotSiriProviderProps,
} from "./siri.types.ts";

/** True for a JSON object (not null, not an array). */
function isObject(node: SiriJson): node is SiriObject {
  return typeof node === "object" && node !== null && !Array.isArray(node);
}

/** Read a SIRI list that may be a single object instead of an array. */
function list(node: SiriJson): SiriJson[] {
  if (node === undefined || node === null) {
    return [];
  }
  if (Array.isArray(node)) {
    const items: SiriJson[] = node;
    return items;
  }
  return [node];
}

/** Follow a path of object keys; `undefined` as soon as a step is missing. */
function at({ node, path }: AtProps): SiriJson {
  let current = node;
  for (const key of path) {
    if (!isObject(current)) {
      return undefined;
    }
    current = current[key];
  }
  return current;
}

/** Read a SIRI scalar that may be wrapped as `{ value }` or a one-item array. */
function scalar(node: SiriJson): string | undefined {
  if (node === undefined || node === null) {
    return undefined;
  }
  if (Array.isArray(node)) {
    return scalar(list(node)[0]);
  }
  if (isObject(node)) {
    return scalar(node.value ?? node.Value ?? node._ ?? node["#text"]);
  }
  if (typeof node === "string") {
    return node;
  }
  if (typeof node === "number" || typeof node === "boolean") {
    return String(node);
  }
  return undefined;
}

/** Convert one SIRI MonitoredStopVisit to the provider-neutral `StopVisit`. */
function toStopVisit({ stopCode, monitoredVisit }: ToStopVisitProps): StopVisit {
  const journey = at({ node: monitoredVisit, path: ["MonitoredVehicleJourney"] });
  const call = at({ node: journey, path: ["MonitoredCall"] });
  const lat = Number(scalar(at({ node: journey, path: ["VehicleLocation", "Latitude"] })));
  const lon = Number(scalar(at({ node: journey, path: ["VehicleLocation", "Longitude"] })));
  const distance = Number(scalar(at({ node: call, path: ["DistanceFromStop"] })));
  const hasLocation = Number.isFinite(lat) && Number.isFinite(lon) && (lat !== 0 || lon !== 0);
  return {
    stopCode:
      scalar(at({ node: call, path: ["StopPointRef"] })) ??
      scalar(at({ node: monitoredVisit, path: ["MonitoringRef"] })) ??
      stopCode,
    lineNumber: scalar(at({ node: journey, path: ["PublishedLineName"] })),
    lineRef: scalar(at({ node: journey, path: ["LineRef"] })),
    directionRef: scalar(at({ node: journey, path: ["DirectionRef"] })),
    operatorRef: scalar(at({ node: journey, path: ["OperatorRef"] })),
    destinationStopCode: scalar(at({ node: journey, path: ["DestinationRef"] })),
    expectedArrival: parseTimestamp(
      scalar(at({ node: call, path: ["ExpectedArrivalTime"] })) ??
        scalar(at({ node: call, path: ["ExpectedDepartureTime"] })),
    ),
    aimedArrival: parseTimestamp(
      scalar(at({ node: call, path: ["AimedArrivalTime"] })) ??
        scalar(at({ node: call, path: ["AimedDepartureTime"] })),
    ),
    originAimedDeparture: parseTimestamp(
      scalar(at({ node: journey, path: ["OriginAimedDepartureTime"] })),
    ),
    vehicleRef: scalar(at({ node: journey, path: ["VehicleRef"] })),
    vehicleLocation: hasLocation ? { lat, lon } : undefined,
    distanceFromStopMeters: Number.isFinite(distance) ? distance : undefined,
    tripRef: scalar(
      at({ node: journey, path: ["FramedVehicleJourneyRef", "DatedVehicleJourneyRef"] }),
    ),
    recordedAt: parseTimestamp(scalar(at({ node: monitoredVisit, path: ["RecordedAtTime"] }))),
    status:
      scalar(at({ node: call, path: ["ArrivalStatus"] })) ??
      scalar(at({ node: call, path: ["DepartureStatus"] })),
    platform:
      scalar(at({ node: call, path: ["ArrivalPlatformName"] })) ??
      scalar(at({ node: call, path: ["DeparturePlatformName"] })),
  };
}

/** Parse a MOT SIRI-SM JSON response; SIRI error conditions are thrown. */
export function parseSiriStopMonitoring({
  stopCode,
  body,
}: ParseSiriStopMonitoringProps): StopMonitoringResult {
  const siri = at({ node: body, path: ["Siri"] }) ?? at({ node: body, path: ["siri"] }) ?? body;
  const delivery =
    at({ node: siri, path: ["ServiceDelivery"] }) ?? at({ node: siri, path: ["serviceDelivery"] });
  if (!isObject(delivery)) {
    throw new Error("SIRI: response has no ServiceDelivery");
  }
  const visits: StopVisit[] = [];
  for (const stopDelivery of list(delivery.StopMonitoringDelivery)) {
    const errorText =
      scalar(at({ node: stopDelivery, path: ["ErrorCondition", "Description"] })) ??
      scalar(at({ node: stopDelivery, path: ["ErrorCondition", "OtherError", "ErrorText"] }));
    const status = at({ node: stopDelivery, path: ["Status"] });
    const failed = status === false || status === "false";
    if (failed && errorText) {
      throw new Error(`SIRI error: ${errorText}`);
    }
    for (const monitoredVisit of list(at({ node: stopDelivery, path: ["MonitoredStopVisit"] }))) {
      visits.push(toStopVisit({ stopCode, monitoredVisit }));
    }
  }
  return {
    stopCode,
    visits,
    responseTime: parseTimestamp(scalar(delivery.ResponseTimestamp)) ?? new Date(),
    provider: "MOT SIRI-SM (official)",
  };
}

/**
 * Direct client for the Ministry of Transport SIRI-SM (Stop Monitoring)
 * service: the official real-time feed that Moovit, HopOn, Google Maps and
 * the "Kol Kav" (*8787) line consume. It needs a free MOT API key, and
 * requests must come from the IP address registered with that key.
 * Docs (Hebrew): https://www.gov.il/he/departments/general/real_time_information_siri
 */
export class MotSiriProvider implements RealtimeProvider {
  readonly name = "siri";
  private readonly url: string;
  private readonly key: string;

  constructor({ url, key }: MotSiriProviderProps) {
    this.url = url;
    this.key = key;
  }

  /** Live visits at one stop within `previewMinutes`. */
  async getStopVisits({
    stopCode,
    previewMinutes,
    lineRef,
  }: GetStopVisitsProps): Promise<StopMonitoringResult> {
    const params = new URLSearchParams({
      Key: this.key,
      MonitoringRef: stopCode,
      PreviewInterval: `PT${Math.max(1, Math.round(previewMinutes))}M`,
      StopVisitDetailLevel: "normal",
    });
    if (lineRef) {
      params.set("LineRef", lineRef);
    }
    const body = await fetchJson({
      url: `${this.url}?${params.toString()}`,
      timeoutMs: 20_000,
      upstream: { service: "mot-siri", endpoint: "SmQuery" },
    });
    return parseSiriStopMonitoring({ stopCode, body });
  }
}
