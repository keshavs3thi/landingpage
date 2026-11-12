// Suggests places-map tags from GPS still present in local photo files. Prints only; writes nothing.
//
//   npm run suggest-places                       look in photos/places/ and ../photo-originals/
//   npm run suggest-places -- --from <folder>    also look in another folder of originals
//
// For each Places photo it looks for GPS in the photo itself, then in any original with the same
// filename (anywhere under the originals folder). Coordinates are rounded to ~0.1° (about 10 km), which
// is all the heat map needs. There is no reverse geocoding and no network access: you name the places.
// Film scans and photos without GPS are listed under "tag by hand".
//
// Output is two ready-to-edit blocks: per-photo `location:` lines for photos/places/category.yml, and
// stub entries for photos/places.yml. Photos within ~25 km of each other share a suggested place.

import { existsSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import exifr from 'exifr';

const args = process.argv.slice(2);
const fromIdx = args.indexOf('--from');
const PLACES = resolve('photos', 'places');
const ORIGINALS = [resolve('..', 'photo-originals'), ...(fromIdx >= 0 ? [resolve(args[fromIdx + 1])] : [])];
const CLUSTER_KM = 25;
const FILM = /(^scan-|^R1-|__)/i; // scans and filenames with __film__ parts: their EXIF is the scanner's

async function* jpegs(dir) {
  if (!existsSync(dir)) return;
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* jpegs(p);
    else if (/\.jpe?g$/i.test(e.name)) yield p;
  }
}

async function gps(path) {
  try {
    const g = await exifr.gps(path);
    return g && Number.isFinite(g.latitude) && Number.isFinite(g.longitude) ? g : undefined;
  } catch {
    return undefined;
  }
}

const km = (a, b) => {
  const r = Math.PI / 180;
  const x = (b.lng - a.lng) * r * Math.cos(((a.lat + b.lat) / 2) * r);
  const y = (b.lat - a.lat) * r;
  return Math.hypot(x, y) * 6371;
};

const photos = [];
for await (const p of jpegs(PLACES)) if (resolve(p, '..') === PLACES) photos.push(p); // loose photos only
if (!photos.length) {
  console.error('No photos found in photos/places/.');
  process.exit(1);
}

// Index originals by lower-case filename. Duplicate names: first match wins, reported below.
const originals = new Map();
const dupes = new Set();
for (const dir of ORIGINALS)
  for await (const p of jpegs(dir)) {
    const k = basename(p).toLowerCase();
    if (originals.has(k)) dupes.add(basename(p));
    else originals.set(k, p);
  }

const tagged = [];
const byHand = [];
for (const p of photos.sort((a, b) => basename(a).localeCompare(basename(b), undefined, { numeric: true }))) {
  const file = basename(p);
  if (FILM.test(file)) {
    byHand.push({ file, why: 'film' });
    continue;
  }
  const g = (await gps(p)) ?? (originals.has(file.toLowerCase()) ? await gps(originals.get(file.toLowerCase())) : undefined);
  if (!g) {
    byHand.push({ file, why: 'no GPS found' });
    continue;
  }
  tagged.push({ file, lat: Math.round(g.latitude * 10) / 10, lng: Math.round(g.longitude * 10) / 10 });
}

// Group nearby photos into suggested places.
const places = [];
for (const t of tagged) {
  const near = places.find((pl) => km(pl, t) < CLUSTER_KM);
  if (near) near.files.push(t.file);
  else places.push({ lat: t.lat, lng: t.lng, files: [t.file], name: `PLACE ${places.length + 1}` });
}

const out = [];
out.push(`# ${photos.length} Places photos: ${tagged.length} with GPS, ${byHand.length} to tag by hand.`);
out.push(`# Rename each PLACE n (e.g. "Kyoto, Japan") in both blocks, then paste.`);
out.push('');
out.push('# ---- photos/places/category.yml ----');
out.push('photos:');
for (const pl of places) for (const f of pl.files) out.push(`  ${f}: { location: "${pl.name}" }`);
for (const { file, why } of byHand) out.push(`  # ${file}: { location: "" }   # ${why}`);
out.push('');
out.push('# ---- photos/places.yml ----');
for (const pl of places) out.push(`"${pl.name}": { lat: ${pl.lat}, lng: ${pl.lng} }   # ${pl.files.length} photo(s)`);
if (dupes.size) {
  out.push('');
  out.push(`# Note: more than one original is named ${[...dupes].slice(0, 5).join(', ')}${dupes.size > 5 ? '…' : ''}; the first found was used.`);
}
console.log(out.join('\n'));
