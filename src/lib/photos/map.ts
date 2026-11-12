// Places map, built entirely at build time: a dot-matrix world (Natural Earth 110m, via world-atlas)
// with heat spots where photos were taken. Coordinates come only from photos/places.yml, keyed by the
// `location:` string each photo already carries. Image GPS is never read here, so published files and
// pages carry no more location detail than the city names Keshav types by hand.
//
// Nothing here ships to the browser: the page gets a finished SVG plus a few numbers.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { geoBounds, geoCentroid, geoContains, geoDistance, geoNaturalEarth1, geoPath } from 'd3-geo';
import type { Feature, FeatureCollection, Geometry } from 'geojson';
import { feature } from 'topojson-client';
import world from 'world-atlas/countries-110m.json';
import { parse as parseYaml } from 'yaml';
import type { Photo } from './types';

// ---- tuning (by feel) -------------------------------------------------------------------------

export const MAP_W = 1000; // viewBox width; height follows the projection
const MARGIN = 6;
const STEP = 6; // dot spacing in viewBox units; rows are offset by half a step (hex-ish grid)
const HEAT_BASE = 13; // heat blob radius for one photo...
const HEAT_PER = 8.5; // ...plus this times sqrt(count)
const MERGE = 14; // places closer than this (viewBox units) share one hotspot
const NEAREST_MAX = 0.09; // radians (~5°): how far a coastal city may sit from its country's centroid
const ANTARCTICA = '010';

const PLACES_FILE = join(process.cwd(), 'photos', 'places.yml');

// ---- types ------------------------------------------------------------------------------------

interface PlaceDef {
  lat: number;
  lng: number;
  label?: string; // display name, if the yml key is not how it should read
  country?: string; // Natural Earth country name, only when the coordinates land in the sea
}

export interface Hotspot<T = number> {
  id: string;
  name: string;
  x: number; // viewBox units
  y: number;
  r: number;
  count: number;
  items: T[]; // for the photo map: indexes into the page's photo list (category.photos = viewer order)
}

export interface DotMap<T = number> {
  width: number;
  height: number;
  land: string; // SVG path data: dots in countries not visited yet
  visited: string; // dots in countries with at least one point
  hotspots: Hotspot<T>[];
  places: number;
  countries: number;
}
export type PlacesMap = DotMap<number>;

// One thing to put on a map. Points with the same `name` share a hotspot; so do points closer than
// `merge` viewBox units.
export interface MapPoint<T> {
  name: string;
  lat: number;
  lng: number;
  item: T;
  label?: string;
  country?: string;
}

const warn = (msg: string) => console.warn(`\x1b[33m[places map]\x1b[0m ${msg}`);

// ---- world ------------------------------------------------------------------------------------

type Country = Feature<Geometry, { name: string }> & { id: string };

interface World {
  projection: ReturnType<typeof geoNaturalEarth1>;
  height: number;
  countries: Country[];
  dots: { x: number; y: number; country: string }[];
}

let worldCache: World | undefined;

function buildWorld(): World {
  const topo = world as any;
  const all = (feature(topo, topo.objects.countries) as unknown as FeatureCollection<Geometry, { name: string }>)
    .features as Country[];
  const countries = all.filter((c) => c.id !== ANTARCTICA);
  const fc = { type: 'FeatureCollection', features: countries } as FeatureCollection;

  const projection = geoNaturalEarth1().fitWidth(MAP_W - 2 * MARGIN, fc);
  const [tx, ty] = projection.translate();
  projection.translate([tx + MARGIN, ty + MARGIN]);
  const [[, y0], [, y1]] = geoPath(projection).bounds(fc);
  const height = Math.ceil(y1 - y0 + 2 * MARGIN);
  projection.translate([tx + MARGIN, ty + MARGIN - y0 + MARGIN]);

  // Cheap rejection before the spherical point-in-polygon test. Boxes that wrap the antimeridian
  // (Russia, Fiji) are always tested.
  const boxes = countries.map((c) => {
    const [[w, s], [e, n]] = geoBounds(c);
    return { c, w, s, e, n, wraps: w > e };
  });

  const dots: World['dots'] = [];
  let row = 0;
  for (let y = STEP / 2; y < height; y += STEP * 0.866, row++) {
    for (let x = (row % 2 ? STEP : STEP / 2); x < MAP_W; x += STEP) {
      const ll = projection.invert!([x, y]);
      if (!ll || !Number.isFinite(ll[0])) continue;
      const [lng, lat] = ll;
      const hit = boxes.find(
        (b) => (b.wraps || (lng >= b.w && lng <= b.e)) && lat >= b.s && lat <= b.n && geoContains(b.c, ll),
      );
      if (hit) dots.push({ x: round(x), y: round(y), country: hit.c.id });
    }
  }
  return { projection, height, countries, dots };
}

const round = (n: number) => Math.round(n * 10) / 10;
const dotPath = (dots: { x: number; y: number }[]) => dots.map((d) => `M${d.x} ${d.y}h0`).join('');
const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\w]+/g, '-')
    .replace(/^-|-$/g, '');

// ---- places -----------------------------------------------------------------------------------

function readPlaces(): Record<string, PlaceDef> {
  if (!existsSync(PLACES_FILE)) return {};
  let raw: unknown;
  try {
    raw = parseYaml(readFileSync(PLACES_FILE, 'utf8'));
  } catch (e) {
    warn(`photos/places.yml: invalid YAML (${(e as Error).message.split('\n')[0]})`);
    return {};
  }
  const out: Record<string, PlaceDef> = {};
  for (const [name, v] of Object.entries((raw ?? {}) as Record<string, any>)) {
    const lat = Number(v?.lat);
    const lng = Number(v?.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      warn(`photos/places.yml: "${name}" needs numeric lat (-90..90) and lng (-180..180)`);
      continue;
    }
    out[name] = { lat, lng, label: v.label, country: v.country };
  }
  return out;
}

function countryOf(w: World, name: string, p: PlaceDef): string | undefined {
  if (p.country) {
    const byName = w.countries.find((c) => c.properties.name.toLowerCase() === p.country!.toLowerCase());
    if (byName) return byName.id;
    warn(`photos/places.yml: "${name}" country "${p.country}" is not a Natural Earth country name`);
  }
  const pt: [number, number] = [p.lng, p.lat];
  const inside = w.countries.find((c) => geoContains(c, pt));
  if (inside) return inside.id;
  // Coastal and island cities can miss the coarse 110m outlines: take the nearest country.
  let best: { id: string; d: number } | undefined;
  for (const c of w.countries) {
    const d = geoDistance(geoCentroid(c), pt);
    if (!best || d < best.d) best = { id: c.id, d };
  }
  if (best && best.d <= NEAREST_MAX) return best.id;
  warn(`photos/places.yml: "${name}" is not inside any country; add \`country: <name>\` to set one`);
  return undefined;
}

// ---- build ------------------------------------------------------------------------------------

// A place by its photos/places.yml key (case-insensitive), or undefined.
export function lookupPlace(name: string): (PlaceDef & { key: string }) | undefined {
  const defs = readPlaces();
  const key = defs[name] ? name : Object.keys(defs).find((k) => k.toLowerCase() === name.toLowerCase());
  return key ? { ...defs[key], key } : undefined;
}

export function buildDotMap<T>(
  points: MapPoint<T>[],
  { merge = MERGE, radius = (n: number) => HEAT_BASE + HEAT_PER * Math.sqrt(n) } = {},
): DotMap<T> {
  const w = (worldCache ??= buildWorld());

  // Group by name, keeping order.
  const groups = new Map<string, MapPoint<T>[]>();
  for (const pt of points) groups.set(pt.name, [...(groups.get(pt.name) ?? []), pt]);

  const visited = new Set<string>();
  const spots: { names: string[]; x: number; y: number; items: T[] }[] = [];
  for (const [name, pts] of groups) {
    const def = pts[0];
    const country = countryOf(w, name, def);
    if (country) visited.add(country);
    const xy = w.projection([def.lng, def.lat]);
    if (!xy) continue;
    const [x, y] = xy;
    const near = spots.find((s) => Math.hypot(s.x - x, s.y - y) < merge);
    const label = def.label ?? name;
    const items = pts.map((p) => p.item);
    if (near) {
      // Weighted toward the place with more points, so the blob sits where most of them are.
      const total = near.items.length + items.length;
      near.x = (near.x * near.items.length + x * items.length) / total;
      near.y = (near.y * near.items.length + y * items.length) / total;
      near.names.push(label);
      near.items.push(...items);
    } else {
      spots.push({ names: [label], x, y, items });
    }
  }

  const hotspots: Hotspot<T>[] = spots
    .map((s) => ({
      id: slug(s.names.join('-')),
      name: s.names.join(' · '),
      x: round(s.x),
      y: round(s.y),
      r: round(radius(s.items.length)),
      count: s.items.length,
      items: s.items,
    }))
    .sort((a, b) => a.x - b.x); // west to east: a sensible tab order

  return {
    width: MAP_W,
    height: w.height,
    land: dotPath(w.dots.filter((d) => !visited.has(d.country))),
    visited: dotPath(w.dots.filter((d) => visited.has(d.country))),
    hotspots,
    places: groups.size,
    countries: visited.size,
  };
}

export function buildPlacesMap(photos: Photo[]): PlacesMap {
  const defs = readPlaces();
  const unknown = new Set<string>();
  const points: MapPoint<number>[] = [];
  photos.forEach((p, i) => {
    const loc = p.info.location;
    if (!loc) return;
    const def = defs[loc];
    if (!def) return void unknown.add(loc);
    points.push({ name: loc, ...def, item: i });
  });
  for (const loc of unknown)
    warn(`location "${loc}" has no entry in photos/places.yml; its photos are left off the map`);
  const map = buildDotMap(points);
  for (const h of map.hotspots) h.items.sort((a, b) => a - b); // merged places: back to page order
  return map;
}

// For Studio's "pick on the map" fallback: the same dot world, plus the projection's parameters so the
// browser can turn a click back into lat/lng (geoNaturalEarth1().scale(s).translate(t).invert).
export function studioWorld() {
  const w = (worldCache ??= buildWorld());
  return {
    width: MAP_W,
    height: w.height,
    land: dotPath(w.dots),
    scale: w.projection.scale(),
    translate: w.projection.translate() as [number, number],
  };
}
