// Build-time data for the About page map: places lived + resume entries, as one dot-matrix map.
import { LIVED } from '../data/about-map';
import { RESUME } from '../data/resume';
import { buildDotMap, lookupPlace, type MapPoint } from './photos/map';

export type AboutItem =
  | { kind: 'lived'; place: string; years?: string }
  | { kind: 'work'; org: string; role?: string; dates?: string };

const MERGE = 9; // tighter than the photo map, so Eindhoven and Stuttgart stay apart

export function buildAboutMap() {
  const points: MapPoint<AboutItem>[] = [];
  const add = (place: string, item: AboutItem, at?: { lat?: number; lng?: number }) => {
    if (at?.lat !== undefined && at.lng !== undefined) return void points.push({ name: place, lat: at.lat, lng: at.lng, item });
    const def = lookupPlace(place);
    if (!def) return console.warn(`[about map] "${place}" has no entry in photos/places.yml; left off the map`);
    points.push({ name: def.key, lat: def.lat, lng: def.lng, label: def.label, country: def.country, item });
  };

  for (const l of LIVED) add(l.place, { kind: 'lived', place: l.place, years: l.years }, l);
  for (const s of RESUME.sections)
    if ('entries' in s)
      for (const e of s.entries)
        if (e.location) add(e.location, { kind: 'work', org: e.org, role: e.role ?? e.subtitle, dates: e.dates });

  const map = buildDotMap(points, { merge: MERGE, radius: (n) => 12 + 5 * Math.sqrt(n) });
  // A merged spot is named after its first place (the lived one, since those are added first).
  for (const h of map.hotspots) h.name = h.name.split(' · ')[0];
  return map;
}
