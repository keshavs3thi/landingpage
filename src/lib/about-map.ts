// Build-time data for the About page map: places + resume entries, as one dot-matrix heatmap.
import { DOTS, PLACES, dotRadius } from '../data/about-map';
import { RESUME } from '../data/resume';
import { buildDotMap, lookupPlace, type MapPoint } from './photos/map';

export type AboutItem =
  | { kind: 'place'; place: string; years: number; note?: string }
  | { kind: 'work'; org: string; role?: string; dates?: string; sub?: boolean }; // sub: under its school

// Tuning (viewBox units; the map is 1000 wide).
const STEP = 9; // coarser than the photo map (6): a bolder dot matrix
const MERGE = 8; // Eindhoven and Stuttgart (~13 apart) stay separate; Santa Clara joins the Bay Area
// Footprint: every place gets a standard area that time can grow by up to TIME_SHARE of it, so short
// stays stay visible: area = A_max * ((1 - TIME_SHARE) + TIME_SHARE * T / T_max).
const R_MAX = 60; // footprint radius of the longest stay
const TIME_SHARE = 0.25;
const COLOR_SHARE = 0.35;
// Dots left off in the bottom-left corner (viewBox units), to clear room for the About text.
const CLEAR_X = 80;
const CLEAR_Y = 300;
// Colour: a "time cone". The node's heat follows the same rule as the area, so every place peaks warm
// and time decides the last COLOR_SHARE: peak = (1 - COLOR_SHARE) + COLOR_SHARE * T / T_max (1 = red).
// A dot at distance d shows peak * (1 - (d / R)^2), fading to cold at the footprint's edge.

export const isLived = (items: AboutItem[]) => items.some((i) => i.kind === 'place' && i.note);
const years = (items: AboutItem[]) => Math.max(0, ...items.map((i) => (i.kind === 'place' ? i.years : 0)));

export function buildAboutMap() {
  const points: MapPoint<AboutItem>[] = [];
  const add = (place: string, item: AboutItem, at?: { lat?: number; lng?: number }) => {
    if (at?.lat !== undefined && at.lng !== undefined) return void points.push({ name: place, lat: at.lat, lng: at.lng, item });
    const def = lookupPlace(place);
    if (!def) return console.warn(`[about map] "${place}" has no entry in photos/places.yml; left off the map`);
    points.push({ name: def.key, lat: def.lat, lng: def.lng, label: def.label, country: def.country, item });
  };

  for (const p of PLACES) add(p.place, { kind: 'place', place: p.place, years: p.years, note: p.note }, p);
  // A role at a school (same logo as an Education entry, e.g. GT's print lab, UWC Africa Week, or an
  // explicit `school`, e.g. Wreck Racing) is listed under that school in the tooltip.
  const schools = new Set(RESUME.sections.flatMap((s) => (s.heading === 'Education' && 'entries' in s ? s.entries : [])));
  const schoolLogos = new Set([...schools].map((e) => e.logo).filter(Boolean));
  for (const s of RESUME.sections)
    if ('entries' in s)
      for (const e of s.entries)
        if (e.location)
          add(e.location, {
            kind: 'work',
            org: e.org,
            role: e.role ?? e.subtitle,
            dates: e.dates,
            sub: !schools.has(e) && (schoolLogos.has(e.school) || schoolLogos.has(e.logo)),
          });

  const longest = Math.max(...PLACES.map((p) => p.years));
  const radiusOf = (T: number) => R_MAX * Math.sqrt(1 - TIME_SHARE + (TIME_SHARE * T) / longest);
  const peakOf = (T: number) => 1 - COLOR_SHARE + (COLOR_SHARE * T) / longest;
  const field = (items: AboutItem[], d: number) => {
    const T = years(items);
    if (!T) return 0;
    const R = radiusOf(T);
    return d >= R ? 0 : peakOf(T) * (1 - (d / R) ** 2);
  };

  const map = buildDotMap(points, {
    step: STEP,
    merge: MERGE,
    snap: true,
    // The South Pacific islands in the bottom-left corner (Fiji, Tonga, Samoa) are left off, so the
    // About page's headshot and text have that whole stretch of ocean (see src/pages/about.astro).
    omit: (d) => d.x < CLEAR_X && d.y > CLEAR_Y,
    radius: (items) => (isLived(items) ? 22 : 15),
    field,
    reach: (items) => radiusOf(years(items)),
    // Neighbours sit at least node radius + their own radius + a gap away from the node.
    node: (items) => DOTS.node * dotRadius(field(items, 0)) + dotRadius(field(items, STEP)) + DOTS.gap,
  });
  // A merged spot is named after its first place (places are added before resume entries).
  for (const h of map.hotspots) h.name = h.name.split(' · ')[0];
  return map;
}
