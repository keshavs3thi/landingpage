// Formatting for EXIF and project.yml values shown in the viewer's info panel.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Film scanners write their own make, model and scan date into the EXIF. A photo whose EXIF names one
// is a film scan: it counts as film unless `medium` says otherwise, and its EXIF is never shown.
const SCANNERS = /noritsu|\bsp-?[0-9]{3,4}\b|frontier|rodfs/i;
export const isScan = (exif: { Make?: string; Model?: string }) => SCANNERS.test(`${exif.Make ?? ''} ${exif.Model ?? ''}`);

export function camera(make?: string, model?: string): string | undefined {
  const mk = make?.trim();
  const md = model?.trim();
  if (!md) return mk || undefined;
  if (!mk || md.toLowerCase().startsWith(mk.toLowerCase().split(' ')[0])) return md;
  return `${mk} ${md}`;
}

export const aperture = (n?: number) => (n ? `f/${Number(n.toFixed(1))}` : undefined);

export function shutter(t?: number): string | undefined {
  if (!t) return undefined;
  if (t >= 1) return `${Number(t.toFixed(1))} s`;
  return `1/${Math.round(1 / t)} s`;
}

export const iso = (n?: number) => (n ? String(n) : undefined);

// Accepts EXIF "2024:02:11 10:00:00" or YAML "2025-03-01". Parsed by hand to avoid timezone shifts.
export function date(raw?: string | Date): string | undefined {
  if (!raw) return undefined;
  const s = raw instanceof Date ? raw.toISOString() : String(raw);
  const m = s.match(/^(\d{4})[:-](\d{2})(?:[:-](\d{2}))?/);
  if (!m) return s;
  const [, y, mo, d] = m;
  const month = MONTHS[Number(mo) - 1];
  if (!month) return s;
  return d ? `${month} ${Number(d)}, ${y}` : `${month} ${y}`;
}

// "Title or Project, location, year" (spec §11).
export const altFallback = (name: string, location?: string, year?: string) =>
  [name, location, year].filter(Boolean).join(', ');

export const slugify = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

// Filename convention: short and sequential. Metadata lives in the yml (Studio → Metadata), never in
// the name.
//
//   <medium>-<year>-<NN>.jpg        film-2023-01.jpg, digital-2025-03.jpg
//
//   NN counts from 01 within one category, medium and year (cars/film-2023-01 and people/film-2023-01
//   are different photos). Once a photo has a conventional name it keeps its number on later renames;
//   new photos take the next free number, in grid order. Every photo needs a year to be renamed.
// The photo's URL is its filename without the extension (/photo/cars/film-2023-01/), unless the yml
// sets a custom `url:` slug (Studio → URLs). Studio → Filenames does the renaming (studio-names.ts).

// The default URL slug: the filename without its extension (an old-style "01-" number dropped).
export function slugFromFile(file: string): string {
  const head = file.replace(/\.[^.]+$/, '');
  return slugify(head.replace(/^\d+[-_ .]+(?=.)/, '')) || slugify(head) || 'photo';
}

export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

// A conventional name, split into its sequence and number; undefined for anything else.
const NAME_RE = /^(film|digital)-(\d{4})-(\d{2,})\.jpe?g$/i;
export function parseName(file: string): { seq: string; n: number } | undefined {
  const m = file.match(NAME_RE);
  return m ? { seq: `${m[1].toLowerCase()}-${m[2]}`, n: Number(m[3]) } : undefined;
}

export const seqOf = (medium: 'film' | 'digital', year: string) => `${medium}-${year}`;
export const buildName = (seq: string, n: number) => `${seq}-${String(n).padStart(2, '0')}.jpg`;

// Common stock names, offered as suggestions in Studio → Metadata.
export const FILM_NAMES: Record<string, string> = {
  'tri-x': 'Tri-X',
  'tri-x-400': 'Tri-X 400',
  'tri-x-320': 'Tri-X 320',
  'tmax-100': 'T-Max 100',
  'tmax-400': 'T-Max 400',
  't-max-100': 'T-Max 100',
  't-max-400': 'T-Max 400',
  'ultramax-400': 'UltraMax 400',
  'colorplus-200': 'ColorPlus 200',
  'cinestill-800t': 'CineStill 800T',
  'cinestill-400d': 'CineStill 400D',
  'cinestill-50d': 'CineStill 50D',
  'hp5-plus': 'HP5 Plus',
  'fp4-plus': 'FP4 Plus',
};

// Numbered files first by number, then unnumbered in natural order (KESH-29 before KESH-133).
const natural = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

export function fileOrder(a: string, b: string): number {
  const na = a.match(/^(\d+)/)?.[1];
  const nb = b.match(/^(\d+)/)?.[1];
  if (na && nb) return Number(na) - Number(nb) || natural(a, b);
  if (na) return -1;
  if (nb) return 1;
  return natural(a, b);
}
