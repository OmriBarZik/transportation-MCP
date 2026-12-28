import type {
  LineFeature,
  MapData,
  MapFeature,
  MapProperties,
  PointFeature,
  Position,
  Fields,
  PickProps,
  PointProps,
} from "./map.types.ts";

/** True for a plain JSON object. */
function isFields(value: unknown): value is Fields {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The JSON objects in a value that should be an array of them. */
function fieldsList(value: unknown): Fields[] {
  return Array.isArray(value) ? value.filter(isFields) : [];
}

/** A finite number, or undefined. */
function finite(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

/** A coordinate to 5 decimals (about 1 m), which is all a map needs. */
function rounded(degrees: number): number {
  return Math.round(degrees * 1e5) / 1e5;
}

/** The [lon, lat] position of an object with `lat` and `lon`, if both are valid. */
function positionOf(fields: Fields): Position | undefined {
  const lat = finite(fields.lat);
  const lon = finite(fields.lon);
  if (lat === undefined || lon === undefined || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return undefined;
  }
  return [rounded(lon), rounded(lat)];
}

/** The listed fields that are strings, numbers or booleans, under the same names. */
function pick({ fields, keys }: PickProps): Record<string, string | number | boolean> {
  const picked: Record<string, string | number | boolean> = {};
  for (const key of keys) {
    const value = fields[key];
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
      picked[key] = value;
    }
  }
  return picked;
}

/** A point feature. */
function point({ coordinates, kind, properties }: PointProps): PointFeature {
  const all: MapProperties = { ...properties, kind };
  return { type: "Feature", geometry: { type: "Point", coordinates }, properties: all };
}

const STOP_FIELDS = ["stop_code", "name", "name_en", "city", "platform"];

/** The stop a result is about (`stop`), as the focus point. */
function focusStop(data: Fields): MapFeature[] {
  const stop = isFields(data.stop) ? data.stop : undefined;
  const position = stop ? positionOf(stop) : undefined;
  return stop && position
    ? [
        point({
          coordinates: position,
          kind: "stop",
          properties: { ...pick({ fields: stop, keys: STOP_FIELDS }), focus: true },
        }),
      ]
    : [];
}

/**
 * Listed stops (`stops`): points, and for a line's stops also the line drawn
 * through them in order. The feed's shapes are not loaded, so the line joins
 * the stops in straight segments (`path: "stop_sequence"`).
 */
function listedStops(data: Fields): MapFeature[] {
  const features: MapFeature[] = [];
  const path: Position[] = [];
  for (const stop of fieldsList(data.stops)) {
    const position = positionOf(stop);
    if (position) {
      path.push(position);
      features.push(
        point({
          coordinates: position,
          kind: "stop",
          properties: pick({ fields: stop, keys: [...STOP_FIELDS, "seq", "minutes_from_start"] }),
        }),
      );
    }
  }
  const line = isFields(data.line) ? data.line : undefined;
  if (line && path.length > 1) {
    const properties: MapProperties = {
      ...pick({ fields: line, keys: ["line_ref", "line_number", "mode", "operator", "to"] }),
      kind: "line",
      path: "stop_sequence",
    };
    const feature: LineFeature = {
      type: "Feature",
      geometry: { type: "LineString", coordinates: path },
      properties,
    };
    features.unshift(feature);
  }
  return features;
}

/** Live vehicles approaching a stop (`lines[].arrivals[].vehicle_location`). */
function arrivingVehicles(data: Fields): MapFeature[] {
  const features: MapFeature[] = [];
  for (const line of fieldsList(data.lines)) {
    for (const arrival of fieldsList(line.arrivals)) {
      const location = isFields(arrival.vehicle_location) ? arrival.vehicle_location : undefined;
      const position = location ? positionOf(location) : undefined;
      if (position) {
        features.push(
          point({
            coordinates: position,
            kind: "vehicle",
            properties: {
              ...pick({ fields: line, keys: ["line_number", "line_ref", "destination"] }),
              ...pick({ fields: arrival, keys: ["vehicle", "minutes", "eta"] }),
            },
          }),
        );
      }
    }
  }
  return features;
}

/** Recorded positions of a line's vehicles (`vehicles`). */
function lineVehicles(data: Fields): MapFeature[] {
  const line = isFields(data.line)
    ? pick({ fields: data.line, keys: ["line_number", "line_ref"] })
    : {};
  const features: MapFeature[] = [];
  for (const vehicle of fieldsList(data.vehicles)) {
    const position = positionOf(vehicle);
    if (position) {
      features.push(
        point({
          coordinates: position,
          kind: "vehicle",
          properties: {
            ...line,
            ...pick({
              fields: vehicle,
              keys: [
                "vehicle",
                "bearing",
                "speed_kmh",
                "recorded_at",
                "age_minutes",
                "delay_minutes",
                "trip_scheduled_start",
                "trip_date",
              ],
            }),
          },
        }),
      );
    }
  }
  return features;
}

/** Every position of a feature. */
function positions(feature: MapFeature): Position[] {
  return feature.geometry.type === "Point"
    ? [feature.geometry.coordinates]
    : feature.geometry.coordinates;
}

/**
 * The places in a tool result as a GeoJSON FeatureCollection, for the
 * built-in view and for any client with a map of its own: the stop a result
 * is about, listed stops, a line's path, and live or recorded vehicles.
 * Undefined when the result has no coordinates.
 */
export function mapData(data: unknown): MapData | undefined {
  if (!isFields(data)) {
    return undefined;
  }
  const features = [
    ...focusStop(data),
    ...listedStops(data),
    ...arrivingVehicles(data),
    ...lineVehicles(data),
  ];
  if (!features.length) {
    return undefined;
  }
  const all = features.flatMap(positions);
  const lons = all.map((position) => position[0]);
  const lats = all.map((position) => position[1]);
  return {
    type: "FeatureCollection",
    bbox: [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)],
    features,
  };
}
