/** A GeoJSON position: longitude first, then latitude (RFC 7946). */
export type Position = [number, number];

/** What a map feature shows. */
export type MapFeatureKind = "stop" | "line" | "vehicle";

/** Flat properties a client map can show as a label or popup. */
export type MapProperties = { kind: MapFeatureKind } & Record<string, string | number | boolean>;

export type PointFeature = {
  type: "Feature";
  geometry: { type: "Point"; coordinates: Position };
  properties: MapProperties;
};

export type LineFeature = {
  type: "Feature";
  geometry: { type: "LineString"; coordinates: Position[] };
  properties: MapProperties;
};

export type MapFeature = PointFeature | LineFeature;

/** A GeoJSON FeatureCollection (RFC 7946) with its bounding box: west, south, east, north. */
export type MapData = {
  type: "FeatureCollection";
  bbox: [number, number, number, number];
  features: MapFeature[];
};

export type Fields = Record<string, unknown>;

export type PickOptions = { fields: Fields; keys: string[] };

export type PointOptions = {
  coordinates: Position;
  kind: MapFeatureKind;
  properties: Record<string, string | number | boolean>;
};
