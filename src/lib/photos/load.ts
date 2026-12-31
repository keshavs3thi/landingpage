// Builds the gallery from the photos/ folder: categories (people, places, cars) -> loose photos and
// optional project folders, plus selected.yml. Metadata comes from the ymls (per-photo override >
// category.yml/project.yml defaults) and then EXIF; film photos ignore EXIF entirely (it's the
// scanner's). The URL slug is the yml 'url' or else the filename (format.ts slugFromFile).
// Duplicate slugs fail the build; everything else that's off is a warning.
//
// Order and placement in every grid come from photos/layout.yml (written by Studio's Layout section,
// npm run studio; see arrange.ts). Featured is the layout's `featured` grid, or selected.yml
// until that exists. Filename numbers only set the default order of photos not arranged yet.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { ImageMetadata } from 'astro';
import exifr from 'exifr';
import sharp from 'sharp';
import { parse as parseYaml } from 'yaml';
import { COLUMN_COUNTS, VIEW, place, resolve, type Cols, type Entry, type Tile, type View } from './arrange';
import * as fmt from './format';
import type { Category, GridLayout, Photo, PhotoData, PhotoInfo, Project } from './types';

// The fixed set of categories, in sidebar order. Each is a folder under photos/.
export const CATEGORIES = [
  { slug: 'people', title: 'People' },
  { slug: 'places', title: 'Places' },
  { slug: 'cars', title: 'Cars' },
] as const;

const ROOT = join(process.cwd(), 'photos');
const MAX_BYTES = 8 * 1024 * 1024;
const MAX_EDGE = 3200;

// Vite turns every source JPEG into ImageMetadata, which getImage() needs. Don't read any property of
// these objects: Astro's proxy then counts the original as used and ships it, EXIF and all.
// Dimensions come from sharp instead.
// Only the category folders: an imported image that's never used skips the resize step, so Astro
// ships it as the untouched original, EXIF and all. Must be a literal; keep in sync with CATEGORIES.
const IMAGES = import.meta.glob<ImageMetadata>('/photos/{people,places,cars}/**/*.{jpg,jpeg,JPG,JPEG}', {
  eager: true,
  import: 'default',
});

export interface Overrides {
  title?: string;
  alt?: string;
  location?: string;
  subject?: string;
  medium?: 'film' | 'digital';
  film?: string;
  camera?: string;
  lens?: string;
  date?: string; // "2024" or "2024-03-01"
  url?: string; // custom URL slug (Studio → URLs); default: the filename without its extension
}

// project.yml, or category.yml for loose photos (title/order/description only apply to projects).
interface GroupYml extends Overrides {
  title?: string;
  order?: number;
  description?: string;
  photos?: Record<string, Overrides>;
}

interface CategoryRef {
  slug: string;
  title: string;
  url: string;
}

// Photos either belong to a project (photos/<category>/<project>/) or sit loose in a category folder
// (photos/<category>/). A group is one of those folders plus its yml.
interface Group {
  category: CategoryRef;
  dir: string; // path under photos/: "people/weddings" or "people"
  yml: GroupYml;
  ymlName: string; // for messages
  project?: { slug: string; title: string; description?: string; url: string };
}

const warn = (msg: string) => console.warn(`\x1b[33m[photos]\x1b[0m ${msg}`);

const isDir = (p: string) => statSync(p).isDirectory();
const list = (p: string) => (existsSync(p) ? readdirSync(p) : []);

function readYaml<T>(path: string): T | undefined {
  if (!existsSync(path)) return undefined;
  try {
    return (parseYaml(readFileSync(path, 'utf8')) ?? undefined) as T | undefined;
  } catch (e) {
    warn(`${path}: invalid YAML (${(e as Error).message.split('\n')[0]})`);
    return undefined;
  }
}

export async function readExif(path: string) {
  try {
    const d = await exifr.parse(path, {
      pick: ['Make', 'Model', 'LensModel', 'FNumber', 'ExposureTime', 'ISO', 'DateTimeOriginal'],
      reviveValues: false, // keep EXIF dates as written; no timezone conversion
    });
    return (d ?? {}) as Record<string, any>;
  } catch {
    return {};
  }
}

// Orientation-corrected size and dominant colour (shown while the image loads).
async function measure(path: string) {
  const img = sharp(path);
  const [m, { dominant: c }] = await Promise.all([img.metadata(), img.stats()]);
  const swap = (m.orientation ?? 1) >= 5;
  return {
    width: swap ? m.height : m.width,
    height: swap ? m.width : m.height,
    color: `#${[c.r, c.g, c.b].map((v) => v.toString(16).padStart(2, '0')).join('')}`,
  };
}

async function loadPhoto(g: Group, file: string): Promise<Photo | undefined> {
  const { category, yml, project } = g;
  const key = `${g.dir}/${file}`;
  const path = join(ROOT, g.dir, file);
  const image = IMAGES[`/photos/${key}`];
  if (!image) {
    warn(`${key}: not picked up as an image (only .jpg/.jpeg are supported)`);
    return undefined;
  }

  const bytes = statSync(path).size;
  if (bytes > MAX_BYTES) warn(`${key}: ${(bytes / 1048576).toFixed(1)} MB; export at 2400-3000px, quality 85-90`);
  const own = yml.photos?.[file] ?? {};
  const custom = own.url === undefined ? undefined : String(own.url);
  if (custom !== undefined && !fmt.SLUG_RE.test(custom))
    warn(`${key}: url "${custom}" ignored; use lowercase letters, digits and single dashes`);
  const customSlug = custom !== undefined && fmt.SLUG_RE.test(custom);
  const slug = customSlug ? custom : fmt.slugFromFile(file);

  const said = own.medium ?? yml.medium;
  // A film photo's EXIF is the scanner's (camera, and the scan date), so none of it is used. Photos
  // not marked either way are read, and count as film when the EXIF names a film scanner.
  const [raw, { width, height, color }] = await Promise.all([said === 'film' ? {} : readExif(path), measure(path)]);
  const scan = fmt.isScan(raw);
  const film = (said ?? (scan ? 'film' : 'digital')) === 'film';
  const exif: Record<string, any> = film || scan ? {} : raw;
  if (Math.max(width, height) > MAX_EDGE)
    warn(`${key}: ${width}x${height}; the long edge should be about 2400-3000px`);

  const pick = <K extends keyof Overrides>(k: K) => own[k] ?? yml[k];
  const date = pick('date') ?? (film ? undefined : exif.DateTimeOriginal);

  const info: PhotoInfo = {
    location: pick('location'),
    subject: pick('subject'),
    camera: pick('camera') ?? (film ? undefined : fmt.camera(exif.Make, exif.Model)),
    lens: pick('lens') ?? (film ? undefined : exif.LensModel),
    film: film ? pick('film') : undefined,
    aperture: fmt.aperture(exif.FNumber),
    shutter: fmt.shutter(exif.ExposureTime),
    iso: fmt.iso(exif.ISO),
    date: fmt.date(date),
  };
  for (const k of Object.keys(info) as (keyof PhotoInfo)[]) if (!info[k]) delete info[k];

  const title = own.title;
  const year = String(date ?? '').match(/^\d{4}/)?.[0];
  return {
    key,
    file,
    slug,
    customSlug,
    category: category.slug,
    categoryTitle: category.title,
    categoryUrl: category.url,
    projectSlug: project?.slug,
    projectTitle: project?.title,
    projectDescription: project?.description,
    url: `${category.url}${slug}/`,
    projectUrl: project?.url,
    image,
    width,
    height,
    color,
    medium: film ? 'film' : 'digital',
    title, // a project title is not a photo title
    year,
    alt: own.alt ?? fmt.altFallback(title ?? project?.title ?? 'Photograph', info.location, year),
    info,
  };
}

async function loadGroup(g: Group): Promise<Photo[]> {
  const files = list(join(ROOT, g.dir))
    .filter((f) => /\.(jpe?g)$/i.test(f))
    .sort(fmt.fileOrder);
  for (const f of Object.keys(g.yml.photos ?? {}))
    if (!files.includes(f)) warn(`${g.dir}/${g.ymlName}: override for "${f}", but no such file`);

  const photos = (await Promise.all(files.map((f) => loadPhoto(g, f)))).filter((p): p is Photo => !!p);

  const missingAlt = photos.filter((p) => !g.yml.photos?.[p.file]?.alt);
  if (missingAlt.length)
    warn(`${g.dir}: ${missingAlt.length} photo(s) without alt text (fallback, e.g. "${missingAlt[0].alt}")`);
  return photos;
}

// Projects and categories before layout.yml is applied: photos in filename order.
export type RawProject = Omit<Project, 'layout'>;
export interface RawCategory extends Omit<Category, 'loose' | 'looseLayout' | 'projects' | 'photos'> {
  loose: Photo[];
  projects: RawProject[];
}

async function loadProject(category: CategoryRef, slug: string): Promise<RawProject & { order?: number }> {
  const dir = `${category.slug}/${slug}`;
  const ymlPath = join(ROOT, dir, 'project.yml');
  const yml = readYaml<GroupYml>(ymlPath) ?? {};
  if (!existsSync(ymlPath)) warn(`${dir}: no project.yml (using the folder name as the title)`);
  if (!/^[a-z0-9-]+$/.test(slug)) warn(`${dir}: folder names become links; use lowercase letters, digits and dashes`);
  const title = yml.title ?? slug;
  const url = `${category.url}#${slug}`;

  const photos = await loadGroup({
    category,
    dir,
    yml,
    ymlName: 'project.yml',
    project: { slug, title, description: yml.description, url },
  });

  return { slug, category: category.slug, title, description: yml.description, url, photos, order: yml.order };
}

async function loadCategory(slug: string, title: string): Promise<RawCategory> {
  const dir = join(ROOT, slug);
  const category = { slug, title, url: `/photo/${slug}/` };
  const sub = list(dir).filter((p) => !p.startsWith('.') && isDir(join(dir, p)));
  // Empty projects are kept here (the arranger shows them); the site leaves them out.
  const projects = (await Promise.all(sub.map((s) => loadProject(category, s))))
    .sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity) || a.title.localeCompare(b.title))
    .map(({ order: _order, ...p }) => p);

  // Photos straight in the category folder need no project. category.yml works like project.yml for them.
  const loose = await loadGroup({
    category,
    dir: slug,
    yml: readYaml<GroupYml>(join(dir, 'category.yml')) ?? {},
    ymlName: 'category.yml',
  });

  // Every photo in a category, in a project or not, gets /photo/<category>/<slug>/.
  const seen = new Map<string, string>();
  for (const p of [...loose, ...projects.flatMap((p) => p.photos)]) {
    const prev = seen.get(p.slug);
    if (prev)
      throw new Error(`[photos] "${prev}" and "${p.key}" would both be ${p.url}. Rename one of them.`);
    seen.set(p.slug, p.key);
  }
  return { slug, title, url: category.url, loose, projects };
}

export interface Sources {
  categories: RawCategory[];
  byKey: Map<string, Photo>; // lowercased photos/-relative path -> photo
}

async function loadSources(): Promise<Sources> {
  if (!existsSync(ROOT)) warn('no photos/ folder; the gallery is empty');

  const known = new Set<string>(CATEGORIES.map((c) => c.slug));
  for (const d of list(ROOT).filter((d) => !d.startsWith('.') && isDir(join(ROOT, d)) && !known.has(d)))
    warn(`photos/${d} is not read; move its photos into ${[...known].join(', ')}`);

  const categories = await Promise.all(CATEGORIES.map((c) => loadCategory(c.slug, c.title)));
  // Case-insensitive, like Windows and macOS: "02-anele1.jpg" in a yml matches 02-anele1.JPG.
  const all = categories.flatMap((c) => [...c.loose, ...c.projects.flatMap((p) => p.photos)]);
  return { categories, byKey: new Map(all.map((p) => [p.key.toLowerCase(), p])) };
}

let sources: Promise<Sources> | undefined;
export const loadPhotoSources = () => (sources ??= loadSources());
// After Studio moves files, adds/removes project folders or edits photo metadata.
export function reloadPhotoSources() {
  sources = undefined;
  cached = undefined;
}

// ---- layout.yml ---------------------------------------------------------------------------------

// PHOTOS_LAYOUT_FILE points elsewhere for testing without touching the real file.
export const LAYOUT_FILE = process.env.PHOTOS_LAYOUT_FILE ?? join(ROOT, 'layout.yml');
const SELECTED_FILE = join(ROOT, 'selected.yml');
export type GridYml = Partial<Record<View, Entry[]>> & {
  hidden?: string[]; // filenames in this grid's folder kept off the site (not deleted)
};
export type LayoutYml = Record<string, GridYml>;

export function readLayout(): LayoutYml {
  const raw = readYaml<unknown>(LAYOUT_FILE);
  if (raw === undefined) return {};
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    warn('photos/layout.yml: expected grids at the top level (featured:, people:, …); ignoring it');
    return {};
  }
  const out: LayoutYml = {};
  for (const [key, grid] of Object.entries(raw as Record<string, any>)) {
    out[key] = {};
    for (const view of ['mobile', 'desktop'] as const) {
      const list = grid?.[view];
      if (list === undefined || list === null) continue;
      if (!Array.isArray(list)) warn(`photos/layout.yml ${key}.${view}: expected a list; ignoring it`);
      else out[key][view] = list;
    }
    if (grid?.hidden != null) {
      if (!Array.isArray(grid.hidden)) warn(`photos/layout.yml ${key}.hidden: expected a list of filenames; ignoring it`);
      else if (key === 'featured') warn('photos/layout.yml featured.hidden: remove photos from Featured instead; ignoring it');
      else out[key].hidden = grid.hidden.map(String);
    }
  }
  return out;
}

// Paths (lowercased, under photos/) of every hidden photo. A grid's key is its folder.
export const hiddenKeys = (layout: LayoutYml) =>
  new Set(
    Object.entries(layout).flatMap(([key, g]) =>
      key === 'featured' ? [] : (g.hidden ?? []).map((f) => `${key}/${f}`.toLowerCase()),
    ),
  );

const normKey = (s: unknown) => String(s).trim().replace(/^\/+|^photos\//g, '');

// Featured: every photo in either featured layout; until there is one, selected.yml.
export function featuredMembers(src: Sources, layout: LayoutYml): Photo[] {
  const grid = layout.featured;
  const hidden = hiddenKeys(layout);
  let keys: string[];
  if (grid) {
    keys = [...(grid.desktop ?? []), ...(grid.mobile ?? [])].map((e) => normKey(e?.photo));
  } else {
    const entries = readYaml<unknown>(SELECTED_FILE);
    if (entries === undefined) warn('photos/selected.yml is missing or empty; Featured will be empty');
    keys = (Array.isArray(entries) ? entries : []).map(normKey);
  }
  const out: Photo[] = [];
  for (const key of keys) {
    const p = src.byKey.get(key.toLowerCase());
    // layout.yml misses and repeats are reported by arrangeGrid.
    if (p && hidden.has(p.key.toLowerCase())) continue; // hidden photos have no page to feature
    if (!p) {
      if (!grid) warn(`selected.yml: "${key}" not found`);
    } else if (!out.includes(p)) out.push(p);
    else if (!grid) warn(`selected.yml: "${key}" is listed twice`);
  }
  return out;
}

// Each photo's id in a grid, as written in layout.yml.
export const gridIds = (key: string, photos: Photo[]) => photos.map((p) => (key === 'featured' ? p.key : p.file));

// Place a grid's photos per layout.yml; returns them in desktop reading order with their tiles.
function arrangeGrid(key: string, photos: Photo[], grid: GridYml | undefined) {
  const ids = gridIds(key, photos);
  const aspects = photos.map((p) => p.width / p.height);
  const tiles = {} as Record<Cols, Tile[]>;
  const height = {} as GridLayout['height'];
  const reading = {} as Record<Cols, number[]>;
  for (const n of COLUMN_COUNTS) {
    const where = `photos/layout.yml ${key}.${VIEW[n]}`;
    const { items, warnings } = resolve(ids, aspects, grid?.[VIEW[n]], n);
    for (const w of warnings) warn(`${where}: ${w}`);
    const p = place(items, n);
    for (const e of p.errors) warn(`${where}: "${ids[items[e.i].i]}": ${e.message}; leaving a gap`);
    tiles[n] = [];
    items.forEach((it, j) => (tiles[n][it.i] = p.tiles[j]));
    height[n] = { k: p.hk, m: p.hm };
    reading[n] = p.order.map((j) => items[j].i);
  }
  const order = reading[3]; // DOM and viewer order: desktop reading order
  const rank = new Map(reading[2].map((i, r) => [i, r]));
  const layout: GridLayout = {
    key,
    tiles: { 2: order.map((i) => tiles[2][i]), 3: order.map((i) => tiles[3][i]) },
    height,
    mobileRank: order.map((i) => rank.get(i)!),
  };
  return { photos: order.map((i) => photos[i]), layout };
}

async function load(): Promise<PhotoData> {
  const src = await loadPhotoSources();
  const layout = readLayout();
  const known = new Set(['featured']);
  const hidden = hiddenKeys(layout);
  const shown = (photos: Photo[]) => photos.filter((p) => !hidden.has(p.key.toLowerCase()));

  const categories: Category[] = src.categories.map((c) => {
    known.add(c.slug);
    const loose = arrangeGrid(c.slug, shown(c.loose), layout[c.slug]);
    const projects = c.projects
      .map((p) => {
        const key = `${c.slug}/${p.slug}`;
        known.add(key);
        const g = arrangeGrid(key, shown(p.photos), layout[key]);
        return { ...p, photos: g.photos, layout: g.layout };
      })
      .filter((p) => p.photos.length > 0); // every photo hidden: no section, no sidebar entry
    return {
      ...c,
      loose: loose.photos,
      looseLayout: loose.layout,
      projects,
      photos: [...loose.photos, ...projects.flatMap((p) => p.photos)],
    };
  });

  const featured = arrangeGrid('featured', featuredMembers(src, layout), layout.featured);
  for (const key of Object.keys(layout))
    if (!known.has(key)) warn(`photos/layout.yml: no grid called "${key}" (folder names must match exactly)`);
  const auto = [...known].filter((k) => !layout[k]?.desktop || !layout[k]?.mobile);
  if (auto.length) warn(`not arranged yet, so laid out automatically: ${auto.join(', ')} (npm run studio)`);

  return { categories, selected: featured.photos, selectedLayout: featured.layout };
}

// The photos are read once; layout.yml and selected.yml are re-applied whenever they change, so
// the dev server picks up the arranger's saves without a restart.
const mtime = (p: string) => (existsSync(p) ? statSync(p).mtimeMs : 0);
let cached: { stamp: string; data: Promise<PhotoData> } | undefined;
export function loadPhotos(): Promise<PhotoData> {
  const stamp = `${mtime(LAYOUT_FILE)}:${mtime(SELECTED_FILE)}`;
  if (cached?.stamp !== stamp) cached = { stamp, data: load() };
  return cached.data;
}
