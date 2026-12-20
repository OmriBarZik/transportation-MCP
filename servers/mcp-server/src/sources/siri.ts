import { fetchJson } from "../util/http.ts";
import { parseTimestamp } from "../util/time.ts";
import type {
  RealtimeProvider,
  StopMonitoringResult,
  StopVisit,
  StopVisitsOptions,
} from "./realtime.types.ts";
import type { SiriJson, SiriObject } from "./siri.types.ts";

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
function at(node: SiriJson, ...path: string[]): SiriJson {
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
function toStopVisit(stopCode: string, monitoredVisit: SiriJson): StopVisit {
  const journey = at(monitoredVisit, "MonitoredVehicleJourney");
  const call = at(journey, "MonitoredCall");
  const lat = Number(scalar(at(journey, "VehicleLocation", "Latitude")));
  const lon = Number(scalar(at(journey, "VehicleLocation", "Longitude")));
  const distance = Number(scalar(at(call, "DistanceFromStop")));
  const hasLocation = Number.isFinite(lat) && Number.isFinite(lon) && (lat !== 0 || lon !== 0);
  return {
    stopCode:
      scalar(at(call, "StopPointRef")) ?? scalar(at(monitoredVisit, "MonitoringRef")) ?? stopCode,
    lineNumber: scalar(at(journey, "PublishedLineName")),
    lineRef: scalar(at(journey, "LineRef")),
    directionRef: scalar(at(journey, "DirectionRef")),
    operatorRef: scalar(at(journey, "OperatorRef")),
    destinationStopCode: scalar(at(journey, "DestinationRef")),
    expectedArrival: parseTimestamp(
      scalar(at(call, "ExpectedArrivalTime")) ?? scalar(at(call, "ExpectedDepartureTime")),
    ),
    aimedArrival: parseTimestamp(
      scalar(at(call, "AimedArrivalTime")) ?? scalar(at(call, "AimedDepartureTime")),
    ),
    originAimedDeparture: parseTimestamp(scalar(at(journey, "OriginAimedDepartureTime"))),
    vehicleRef: scalar(at(journey, "VehicleRef")),
    vehicleLocation: hasLocation ? { lat, lon } : undefined,
    distanceFromStopMeters: Number.isFinite(distance) ? distance : undefined,
    tripRef: scalar(at(journey, "FramedVehicleJourneyRef", "DatedVehicleJourneyRef")),
    recordedAt: parseTimestamp(scalar(at(monitoredVisit, "RecordedAtTime"))),
    status: scalar(at(call, "ArrivalStatus")) ?? scalar(at(call, "DepartureStatus")),
    platform: scalar(at(call, "ArrivalPlatformName")) ?? scalar(at(call, "DeparturePlatformName")),
  };
}

/** Parse a MOT SIRI-SM JSON response; SIRI error conditions are thrown. */
export function parseSiriStopMonitoring(stopCode: string, body: SiriJson): StopMonitoringResult {
  const siri = at(body, "Siri") ?? at(body, "siri") ?? body;
  const delivery = at(siri, "ServiceDelivery") ?? at(siri, "serviceDelivery");
  if (!isObject(delivery)) {
    throw new Error("SIRI: response has no ServiceDelivery");
  }
  const visits: StopVisit[] = [];
  for (const stopDelivery of list(delivery.StopMonitoringDelivery)) {
    const errorText =
      scalar(at(stopDelivery, "ErrorCondition", "Description")) ??
      scalar(at(stopDelivery, "ErrorCondition", "OtherError", "ErrorText"));
    const status = at(stopDelivery, "Status");
    const failed = status === false || status === "false";
    if (failed && errorText) {
      throw new Error(`SIRI error: ${errorText}`);
    }
    for (const monitoredVisit of list(at(stopDelivery, "MonitoredStopVisit"))) {
      visits.push(toStopVisit(stopCode, monitoredVisit));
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

  constructor(url: string, key: string) {
    this.url = url;
    this.key = key;
  }

  /** Live visits at one stop within `previewMinutes`. */
  async getStopVisits(stopCode: string, options: StopVisitsOptions): Promise<StopMonitoringResult> {
    const params = new URLSearchParams({
      Key: this.key,
      MonitoringRef: stopCode,
      PreviewInterval: `PT${Math.max(1, Math.round(options.previewMinutes))}M`,
      StopVisitDetailLevel: "normal",
    });
    if (options.lineRef) {
      params.set("LineRef", options.lineRef);
    }
    const body = await fetchJson(`${this.url}?${params.toString()}`, { timeoutMs: 20_000 });
    return parseSiriStopMonitoring(stopCode, body);
  }
}
