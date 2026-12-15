/**
 * Direct client for the Ministry of Transport SIRI-SM (Stop Monitoring) service.
 *
 * This is the official real-time feed that Moovit, HopOn, Waze/Google Maps,
 * the operators' apps and the "Kol Kav" (*8787) service consume. Access needs
 * a free API key from the MOT ("SIRI" developer registration), and requests
 * must come from the IP address registered with the key.
 *
 * Docs (Hebrew): https://www.gov.il/he/departments/general/real_time_information_siri
 */
import { fetchJson } from "../util/http.js";
import { parseTimestamp } from "../util/time.js";
import { RealtimeProvider, StopMonitoringResult, StopVisit } from "./realtime-types.js";

type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** SIRI JSON sometimes wraps scalars as {"value": x} or arrays of one item. */
function val(x: Any): string | undefined {
  if (x === undefined || x === null) return undefined;
  if (Array.isArray(x)) return val(x[0]);
  if (typeof x === "object") return val(x.value ?? x.Value ?? x._ ?? x["#text"]);
  return String(x);
}

function arr<T = Any>(x: Any): T[] {
  if (x === undefined || x === null) return [];
  return Array.isArray(x) ? x : [x];
}

export function parseSiriStopMonitoring(stopCode: string, body: Any): StopMonitoringResult {
  const siri = body?.Siri ?? body?.siri ?? body;
  const sd = siri?.ServiceDelivery ?? siri?.serviceDelivery;
  if (!sd) throw new Error("SIRI: response has no ServiceDelivery");
  const visits: StopVisit[] = [];
  for (const smd of arr(sd.StopMonitoringDelivery)) {
    const errText = val(smd?.ErrorCondition?.Description) ?? val(smd?.ErrorCondition?.OtherError?.ErrorText);
    if (smd?.Status === false || smd?.Status === "false") {
      if (errText) throw new Error(`SIRI error: ${errText}`);
    }
    for (const msv of arr(smd.MonitoredStopVisit)) {
      const mvj = msv.MonitoredVehicleJourney ?? {};
      const call = mvj.MonitoredCall ?? {};
      const loc = mvj.VehicleLocation;
      const lat = Number(val(loc?.Latitude));
      const lon = Number(val(loc?.Longitude));
      const dist = Number(val(call.DistanceFromStop));
      visits.push({
        stopCode: val(call.StopPointRef) ?? val(msv.MonitoringRef) ?? stopCode,
        lineNumber: val(mvj.PublishedLineName),
        lineRef: val(mvj.LineRef),
        directionRef: val(mvj.DirectionRef),
        operatorRef: val(mvj.OperatorRef),
        destinationStopCode: val(mvj.DestinationRef),
        expectedArrival: parseTimestamp(val(call.ExpectedArrivalTime) ?? val(call.ExpectedDepartureTime)),
        aimedArrival: parseTimestamp(val(call.AimedArrivalTime) ?? val(call.AimedDepartureTime)),
        originAimedDeparture: parseTimestamp(val(mvj.OriginAimedDepartureTime)),
        vehicleRef: val(mvj.VehicleRef),
        vehicleLocation: Number.isFinite(lat) && Number.isFinite(lon) && (lat !== 0 || lon !== 0) ? { lat, lon } : undefined,
        distanceFromStopMeters: Number.isFinite(dist) ? dist : undefined,
        tripRef: val(mvj.FramedVehicleJourneyRef?.DatedVehicleJourneyRef),
        recordedAt: parseTimestamp(val(msv.RecordedAtTime)),
      });
    }
  }
  return {
    stopCode,
    visits,
    responseTime: parseTimestamp(val(sd.ResponseTimestamp)) ?? new Date(),
    provider: "MOT SIRI-SM (official)",
  };
}

export class MotSiriProvider implements RealtimeProvider {
  readonly name = "siri";
  constructor(private readonly url: string, private readonly key: string) {}

  async getStopVisits(stopCode: string, opts: { previewMinutes: number; lineRef?: string }): Promise<StopMonitoringResult> {
    const params = new URLSearchParams({
      Key: this.key,
      MonitoringRef: stopCode,
      PreviewInterval: `PT${Math.max(1, Math.round(opts.previewMinutes))}M`,
      StopVisitDetailLevel: "normal",
    });
    if (opts.lineRef) params.set("LineRef", opts.lineRef);
    const body = await fetchJson(`${this.url}?${params}`, { timeoutMs: 20_000 });
    return parseSiriStopMonitoring(stopCode, body);
  }
}
