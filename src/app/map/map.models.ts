export type BaseMap = 'AERIAL' | 'SATELLITE' | 'STREET';
export type FeatureType = 'CADASTRAL_PARCEL' | 'AGRICULTURAL_FIELD';
export type MarkingStatus = 'OWNED' | 'LEASED' | 'INTERESTED';
export type Position = number[];
export type LandGeometry = { type: 'Polygon'; coordinates: Position[][] }
  | { type: 'MultiPolygon'; coordinates: Position[][][] };

export interface LandProperties {
  featureType: FeatureType;
  source: string;
  sourceFeatureId: string;
  referenceYear: number | null;
  parcelNumber: string | null;
  numerator: string | null;
  denominator: string | null;
  cadastralDistrict: string | null;
  cadastralDistrictNumber?: string | null;
  municipality: string | null;
  areaSquareMeters: number | null;
  areaEstimated: boolean;
  landUse: string | null;
  cropCode: string | null;
  cropGroup: string | null;
  faktCode?: string | null;
  faktMeasure?: string | null;
  sourceRetrievedAt: string;
}

export interface LandFeature {
  type: 'Feature';
  id: string;
  geometry: LandGeometry;
  properties: LandProperties;
}

export interface ParcelFieldMatches {
  cadastralDistrictNumber?: string | null;
  referenceYear: number;
  parcelRetrievedAt: string;
  truncated: boolean;
  matches: { feature: LandFeature; overlapSquareMeters: number; parcelCoveragePercent: number }[];
}

export interface LandCollection {
  type: 'FeatureCollection';
  features: LandFeature[];
  truncated: boolean;
}

export interface LandLabel { id: number; kind: 'GROUP' | 'TAG'; name: string; version: number; }
export interface ParcelReview {
  status: 'UNCHANGED' | 'CHANGED' | 'NOT_FOUND' | 'UNAVAILABLE';
  checkedAt: string; savedRetrievedAt: string; savedVersion: number;
  differences: string[]; current: LandFeature | null;
}

export interface Marking {
  id: number;
  feature: LandFeature;
  status: MarkingStatus;
  note: string;
  displayName: string;
  groupId: number | null;
  tagIds: number[];
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface Preferences {
  longitude: number;
  latitude: number;
  zoom: number;
  base: BaseMap;
  parcels: boolean;
  labels: boolean;
  fields: boolean;
  markings: boolean;
  opacity: number;
  year: number | null;
  startLongitude: number | null;
  startLatitude: number | null;
  startZoom: number | null;
}

export interface MapConfig {
  satellite: string;
  satelliteAttribution: string;
  street: string;
  dop: string;
}

export interface LocationResult {
  name: string;
  latitude: number;
  longitude: number;
}

export const DEFAULT_MAP_CONFIG: MapConfig = {
  satellite: 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg',
  satelliteAttribution: 'EOX IT Services GmbH, Copernicus Sentinel 2016, CC BY 4.0',
  street: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  dop: 'https://owsproxy.lgl-bw.de/owsproxy/ows/WMS_LGL-BW_ATKIS_DOP_20_C'
};

export const DEFAULT_PREFERENCES: Preferences = {
  longitude: 9.185, latitude: 48.865, zoom: 16,
  base: 'AERIAL', parcels: true, labels: true, fields: false, markings: true, opacity: 1, year: null,
  startLongitude: null, startLatitude: null, startZoom: null
};

export const STATUSES: readonly MarkingStatus[] = ['OWNED', 'LEASED', 'INTERESTED'];

export function summarize(markings: Marking[]) {
  const groups = new Map<string, { type: FeatureType; year: number | null; totals: Record<MarkingStatus, number>;
    counts: Record<MarkingStatus, number>; unknown: number }>();
  for (const marking of markings) {
    const p = marking.feature.properties;
    const key = `${p.featureType}:${p.referenceYear}`;
    let group = groups.get(key);
    if (!group) {
      group = { type: p.featureType, year: p.referenceYear,
        totals: { OWNED: 0, LEASED: 0, INTERESTED: 0 }, counts: { OWNED: 0, LEASED: 0, INTERESTED: 0 }, unknown: 0 };
      groups.set(key, group);
    }
    group.totals[marking.status] += p.areaSquareMeters ?? 0;
    group.counts[marking.status]++;
    if (p.areaSquareMeters === null) group.unknown++;
  }
  return [...groups.values()];
}
