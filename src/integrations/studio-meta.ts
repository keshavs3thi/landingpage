// Studio's Metadata section, server side: what each photo's fields are and where they come from,
// writing per-photo overrides into the folder's category.yml / project.yml `photos:` block, new places
// into photos/places.yml, and an offline city search for place coordinates.
//
// YAML is edited through the `yaml` Document API so comments and everything else in the files survive.
// Writes go to a temp file first and are renamed into place, so a crash never leaves half a file.

import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { isMap, parseDocument, type Document } from 'yaml';

type LoadModule = typeof import('../lib/photos/load');
type FormatModule = typeof import('../lib/photos/format');
type Photo = import('../lib/photos/types').Photo;

export class Refused extends Error {}

const ROOT = join(process.cwd(), 'photos');
const PLACES_FILE = join(ROOT, 'places.yml');
const MAX_LEN = 300;

// Every field a photo can override, in panel order. Folder ymls can set defaults for some of them.
// url (a custom URL slug) is edited in Studio → URLs, not in the Metadata panel.
export const FIELDS = ['medium', 'film', 'camera', 'lens', 'date', 'location', 'subject', 'title', 'alt', 'url'] as const;
export type Field = (typeof FIELDS)[number];
const FOLDER_FIELDS: Field[] = ['medium', 'film', 'camera', 'lens', 'date', 'location', 'subject'];

// Where an inherited value comes from, shown in the panel's placeholders.
type From = 'folder' | 'EXIF' | 'automatic';
interface Inherited {
  value: string;
  from: From;
}

export interface MetaPhoto {
  key: string; // path under photos/
  file: string;
  grid: string; // "people" or "people/anele": the folder, and the yml it writes to
  hidden: boolean;
  color: string;
  aspect: number;
  url: string;
  own: Partial<Record<Field, string>>; // this photo's overrides as written in the yml
  inherit: Partial<Record<Field, Inherited>>; // what each field is without an override
}

const ymlPath = (grid: string) => join(ROOT, grid, grid.includes('/') ? 'project.yml' : 'category.yml');
const gridOf = (p: Photo) => (p.projectSlug ? `${p.category}/${p.projectSlug}` : p.category);

function readDoc(path: string): Document {
  const doc = parseDocument(existsSync(path) ? readFileSync(path, 'utf8') : '');
  if (doc.errors.length) throw new Refused(`${path.slice(ROOT.length + 1)}: invalid YAML (${doc.errors[0].message.split('\n')[0]})`);
  return doc;
}

function writeAtomic(path: string, text: string) {
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, text);
  renameSync(tmp, path);
}

const str = (v: unknown) => (v === undefined || v === null || v === '' ? undefined : String(v));

// ---- reading ----------------------------------------------------------------------------------

export async function metaData(load: LoadModule, fmt: FormatModule) {
  const src = await load.loadPhotoSources();
  const hidden = load.hiddenKeys(load.readLayout());
  const ymls = new Map<string, Record<string, any>>();
  const yml = (grid: string) => {
    if (!ymls.has(grid)) ymls.set(grid, (readDoc(ymlPath(grid)).toJS() as Record<string, any>) ?? {});
    return ymls.get(grid)!;
  };

  const photos: MetaPhoto[] = [];
  const grids: { key: string; title: string; category: string; project?: string }[] = [];
  for (const c of src.categories) {
    grids.push({ key: c.slug, title: c.title, category: c.slug });
    for (const pr of c.projects) grids.push({ key: `${c.slug}/${pr.slug}`, title: pr.title, category: c.slug, project: pr.slug });
    for (const p of [...c.loose, ...c.projects.flatMap((pr) => pr.photos)]) {
      const grid = gridOf(p);
      const y = yml(grid);
      const rawOwn = (isPlainObject(y.photos) && isPlainObject(y.photos[p.file]) ? y.photos[p.file] : {}) as Record<string, unknown>;
      const own: MetaPhoto['own'] = {};
      for (const f of FIELDS) {
        const v = str(rawOwn[f]);
        if (v !== undefined) own[f] = v;
      }
      const folder = (f: Field) => (FOLDER_FIELDS.includes(f) ? str(y[f]) : undefined);
      // Same rule as load.ts: scanner EXIF marks a photo as film and is never offered as a value.
      const said = own.medium ?? folder('medium');
      const raw = said === 'film' ? {} : await load.readExif(join(ROOT, p.key));
      const scan = fmt.isScan(raw);
      const exif: Record<string, any> = scan ? {} : raw;

      const inherit: MetaPhoto['inherit'] = {};
      const set = (f: Field, value: string | undefined, from: From) => {
        if (value && !inherit[f]) inherit[f] = { value, from };
      };
      set('medium', folder('medium'), 'folder');
      set('medium', scan ? 'film' : undefined, 'EXIF');
      set('medium', 'digital', 'automatic');
      set('film', folder('film'), 'folder');
      set('camera', folder('camera'), 'folder');
      set('camera', fmt.camera(exif.Make, exif.Model), 'EXIF');
      set('lens', folder('lens'), 'folder');
      set('lens', exif.LensModel, 'EXIF');
      set('date', folder('date'), 'folder');
      set('date', fmt.date(exif.DateTimeOriginal), 'EXIF');
      set('location', folder('location'), 'folder');
      set('subject', folder('subject'), 'folder');
      // The alt the build makes up when none is written (load.ts), from the current values.
      set('alt', fmt.altFallback(p.title ?? p.projectTitle ?? 'Photograph', p.info.location, p.year), 'automatic');

      photos.push({
        key: p.key,
        file: p.file,
        grid,
        hidden: hidden.has(p.key.toLowerCase()),
        color: p.color,
        aspect: p.width / p.height,
        url: p.url,
        own,
        inherit,
      });
    }
  }

  // Suggestions: every value in use, plus common film stock names.
  const used = (f: Field) =>
    [...new Set(photos.flatMap((p) => [p.own[f], p.inherit[f]?.from !== 'automatic' ? p.inherit[f]?.value : undefined]).filter((v): v is string => !!v))].sort(
      (a, b) => a.localeCompare(b),
    );
  const suggest = {
    film: [...new Set([...used('film'), ...Object.values(fmt.FILM_NAMES)])].sort((a, b) => a.localeCompare(b)),
    camera: used('camera'),
    lens: used('lens'),
    subject: used('subject'),
  };

  return { grids, photos, places: readPlaces(), suggest };
}

const isPlainObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

function readPlaces(): Record<string, { lat: number; lng: number }> {
  const raw = (readDoc(PLACES_FILE).toJS() ?? {}) as Record<string, any>;
  const out: Record<string, { lat: number; lng: number }> = {};
  for (const [k, v] of Object.entries(raw))
    if (Number.isFinite(Number(v?.lat)) && Number.isFinite(Number(v?.lng))) out[k] = { lat: Number(v.lat), lng: Number(v.lng) };
  return out;
}

// ---- writing ----------------------------------------------------------------------------------

export interface Change {
  key: string;
  set?: Partial<Record<Field, string>>;
  unset?: Field[];
}

function clean(field: Field, value: unknown): string {
  const v = String(value ?? '').trim();
  if (!v) throw new Refused(`${field}: empty value; use Clear to remove a field`);
  if (v.length > MAX_LEN) throw new Refused(`${field}: longer than ${MAX_LEN} characters`);
  if (field === 'medium' && v !== 'film' && v !== 'digital') throw new Refused('medium must be film or digital');
  if (field === 'url' && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v)) throw new Refused(`url "${v}": use lowercase letters, digits and single dashes`);
  if (field === 'date' && !/^\d{4}(-\d{2}(-\d{2})?)?$/.test(v)) throw new Refused(`date "${v}": use YYYY, YYYY-MM or YYYY-MM-DD`);
  return v;
}

export async function saveMeta(
  load: LoadModule,
  body: { changes?: Change[]; places?: Record<string, { lat: unknown; lng: unknown }> },
) {
  const src = await load.loadPhotoSources();
  const changes = Array.isArray(body.changes) ? body.changes : [];
  const places = isPlainObject(body.places) ? body.places : {};

  // Validate everything before writing anything.
  const byGrid = new Map<string, { file: string; set: [Field, string][]; unset: Field[] }[]>();
  for (const c of changes) {
    const p = src.byKey.get(String(c.key).toLowerCase());
    if (!p) throw new Refused(`no photo photos/${c.key}`);
    const set = Object.entries(c.set ?? {}).map(([f, v]) => {
      if (!FIELDS.includes(f as Field)) throw new Refused(`unknown field: ${f}`);
      return [f as Field, clean(f as Field, v)] as [Field, string];
    });
    const unset = (c.unset ?? []).map((f) => {
      if (!FIELDS.includes(f)) throw new Refused(`unknown field: ${f}`);
      return f;
    });
    const url = set.find(([f]) => f === 'url')?.[1];
    if (url) {
      const clash = [...src.byKey.values()].find((o) => o.category === p.category && o.key !== p.key && o.slug === url);
      if (clash) throw new Refused(`url "${url}" is already used by photos/${clash.key}`);
    }
    const grid = gridOf(p);
    byGrid.set(grid, [...(byGrid.get(grid) ?? []), { file: p.file, set, unset }]);
  }
  const newPlaces = Object.entries(places).map(([name, v]) => {
    const n = name.trim();
    const lat = Number(v?.lat);
    const lng = Number(v?.lng);
    if (!n || n.length > MAX_LEN) throw new Refused('a place needs a name');
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180)
      throw new Refused(`place "${n}": lat must be -90..90 and lng -180..180`);
    return { name: n, lat: Math.round(lat * 1e4) / 1e4, lng: Math.round(lng * 1e4) / 1e4 };
  });

  const written: string[] = [];
  for (const [grid, edits] of byGrid) {
    const path = ymlPath(grid);
    const created = !existsSync(path);
    const doc = readDoc(path);
    if (!isMap(doc.contents)) doc.contents = doc.createNode({}) as never;
    if (created && !grid.includes('/'))
      doc.commentBefore = ` Defaults and per-photo details for the photos loose in photos/${grid}/.\n Edited by Studio (npm run studio → Metadata); safe to edit by hand.`;
    for (const e of edits) {
      for (const f of e.unset) doc.deleteIn(['photos', e.file, f]);
      for (const [f, v] of e.set) {
        if (!doc.hasIn(['photos', e.file])) {
          const node = doc.createNode({ [f]: v });
          node.flow = true; // one compact line per photo: `01.JPG: { film: HP5, camera: Pentax K1000 }`
          doc.setIn(['photos', e.file], node);
        } else doc.setIn(['photos', e.file, f], v);
      }
      // Prune what became empty.
      const entry = doc.getIn(['photos', e.file]);
      if (isMap(entry) && !entry.items.length) doc.deleteIn(['photos', e.file]);
    }
    const photos = doc.get('photos');
    if (isMap(photos) && !photos.items.length) doc.delete('photos');
    writeAtomic(path, doc.toString());
    written.push(path.slice(ROOT.length + 1).replace(/\\/g, '/'));
  }

  if (newPlaces.length) {
    const doc = readDoc(PLACES_FILE);
    if (!isMap(doc.contents)) doc.contents = doc.createNode({}) as never;
    for (const pl of newPlaces) {
      const node = doc.createNode({ lat: pl.lat, lng: pl.lng });
      node.flow = true;
      doc.set(pl.name, node);
    }
    writeAtomic(PLACES_FILE, doc.toString());
    written.push('places.yml');
  }
  return written;
}

// ---- offline city search (GeoNames cities of 1000+ people, via all-the-cities) -------------------

interface City {
  name: string;
  altName: string;
  country: string;
  adminCode: string;
  population: number;
  loc: { coordinates: [number, number] };
}

let cities: { c: City; keys: string[] }[] | undefined;
const fold = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();
const countryName = new Intl.DisplayNames(['en'], { type: 'region' });

export function searchCities(q: string, limit = 8) {
  const query = fold(q).split(',')[0].trim();
  if (query.length < 2) return [];
  cities ??= (createRequire(import.meta.url)('all-the-cities') as City[]).map((c) => ({
    c,
    keys: [c.name, ...(c.altName ? c.altName.split(',') : [])].map(fold),
  }));
  return cities
    .filter(({ keys }) => keys.some((k) => k.startsWith(query)))
    .sort((a, b) => b.c.population - a.c.population)
    .slice(0, limit)
    .map(({ c }) => {
      // US places read "City, ST" (like "Atlanta, GA"); everywhere else "City, Country".
      const where = c.country === 'US' && /^[A-Z]{2}$/.test(c.adminCode) ? c.adminCode : (countryName.of(c.country) ?? c.country);
      return {
        label: `${c.name}, ${where}`,
        lat: Math.round(c.loc.coordinates[1] * 1e4) / 1e4,
        lng: Math.round(c.loc.coordinates[0] * 1e4) / 1e4,
        population: c.population,
      };
    });
}
