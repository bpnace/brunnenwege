import rawData from "../data.json";
import rawWalking from "../walking.json";
import rawWater from "../water.json";

export type MapPoint = [number, number];

export interface AtlasBlock {
  id: string;
  name: string;
  x: number;
  y: number;
  rings: MapPoint[][];
  distance: number;
  fountain: string;
  pop: number;
}

export interface AtlasFountain {
  id: number;
  name: string;
  x: number;
  y: number;
  district?: string;
  season?: string;
}

export interface WalkingRecord {
  m?: number;
  mExact?: number;
  originStreet?: string;
  fountain?: string;
  path?: MapPoint[];
}

export interface AtlasScenario {
  name: string;
  site: string;
  street: string;
  x: number;
  y: number;
  gainResidents: number;
  localGainResidents: number;
  gainBlocks: number;
  localGainBlocks: number;
  ids: string[];
  localIds: string[];
}

export interface AtlasWaterway {
  id: number;
  name: string;
  kind: string;
  path: MapPoint[];
}

export interface AtlasWater {
  rings: MapPoint[][];
  areas: Array<{ id: number; name: string; start: number; count: number }>;
  waterways: AtlasWaterway[];
}

export interface AtlasData {
  blocks: AtlasBlock[];
  fountains: AtlasFountain[];
  walking: Record<string, WalkingRecord>;
  scenarios: AtlasScenario[];
  water: AtlasWater;
  district: string;
}

type RawAtlas = {
  blocks?: Array<Record<string, unknown>>;
  fountains?: Array<Record<string, unknown>>;
  meta?: { district?: string };
};

type RawWalking = {
  blocks?: Record<string, Record<string, unknown>>;
  scenarios?: Array<Record<string, unknown>>;
};

type RawWater = {
  rings?: number[][][];
  areas?: Array<Record<string, unknown>>;
  waterways?: Array<Record<string, unknown>>;
};

const asNumber = (value: unknown, fallback = 0) =>
  typeof value === "number" && Number.isFinite(value) ? value : fallback;

const asString = (value: unknown, fallback = "") =>
  typeof value === "string" && value.length ? value : fallback;

const asPoints = (value: unknown): MapPoint[] =>
  Array.isArray(value)
    ? value
        .filter(
          (point): point is [unknown, unknown] =>
            Array.isArray(point) && point.length >= 2,
        )
        .map(([x, y]) => [asNumber(x), asNumber(y)])
    : [];

const asRings = (value: unknown): MapPoint[][] =>
  Array.isArray(value) ? value.map(asPoints).filter((ring) => ring.length > 2) : [];

export function createAtlasData(
  atlas: RawAtlas,
  walking: RawWalking,
  water: RawWater,
): AtlasData {
  const blocks = (atlas.blocks ?? []).map((block) => ({
    id: asString(block.id),
    name: asString(block.name, "Unbenannte Fläche"),
    x: asNumber(block.x),
    y: asNumber(block.y),
    rings: asRings(block.rings),
    distance: asNumber(block.distance),
    fountain: asString(block.fountain),
    pop: asNumber(block.pop),
  }));

  const fountains = (atlas.fountains ?? []).map((fountain) => ({
    id: asNumber(fountain.id),
    name: asString(fountain.name, "Trinkbrunnen"),
    x: asNumber(fountain.x),
    y: asNumber(fountain.y),
    district: asString(fountain.district),
    season: asString(fountain.season),
  }));

  const walkingBlocks = Object.fromEntries(
    Object.entries(walking.blocks ?? {}).map(([id, record]) => [id, {
      m: asNumber(record.m),
      mExact: asNumber(record.mExact),
      originStreet: asString(record.originStreet),
      fountain: asString(record.fountain),
      path: asPoints(record.path),
    }]),
  );

  const scenarios = (walking.scenarios ?? []).map((scenario) => ({
    name: asString(scenario.name, "Standort"),
    site: asString(scenario.site),
    street: asString(scenario.street),
    x: asNumber(scenario.x),
    y: asNumber(scenario.y),
    gainResidents: asNumber(scenario.gainResidents ?? scenario.gain),
    localGainResidents: asNumber(scenario.localGainResidents ?? scenario.localGain),
    gainBlocks: asNumber(scenario.gainBlocks ?? scenario.blocks),
    localGainBlocks: asNumber(scenario.localGainBlocks ?? scenario.localBlocks),
    ids: Array.isArray(scenario.ids) ? scenario.ids.map(String) : [],
    localIds: Array.isArray(scenario.localIds) ? scenario.localIds.map(String) : [],
  }));

  const waterRings = (water.rings ?? []).map((ring) => asPoints(ring));
  const areas = (water.areas ?? []).map((area) => ({
    id: asNumber(area.id),
    name: asString(area.name, "Gewässer"),
    start: asNumber(area.start),
    count: asNumber(area.count),
  }));
  const waterways = (water.waterways ?? []).map((line) => ({
    id: asNumber(line.id),
    name: asString(line.name, "Gewässer"),
    kind: asString(line.kind),
    path: asPoints(line.path),
  }));

  return {
    blocks,
    fountains,
    walking: walkingBlocks,
    scenarios,
    water: { rings: waterRings, areas, waterways },
    district: asString(atlas.meta?.district, "Friedrichshain-Kreuzberg"),
  };
}

export const ATLAS_DATA = createAtlasData(rawData, rawWalking, rawWater);
