// Studio's Filenames section, server side: works out every photo's conventional filename from its
// current metadata (format.ts convention) and renames the files, keeping everything that refers to a
// photo by filename in step: the folder's category.yml / project.yml `photos:` keys, layout.yml
// (grids, Featured, hidden), selected.yml, and the full-size original in ../photo-originals/.

import { existsSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isMap, isScalar, isSeq, parseDocument } from 'yaml';
import { ORIGINALS } from '../lib/photos/shrink';
import { Refused } from './studio-meta';

type LoadModule = typeof import('../lib/photos/load');
type FormatModule = typeof import('../lib/photos/format');
type Layout = import('../lib/photos/load').LayoutYml;

const ROOT = join(process.cwd(), 'photos');

export interface Rename {
  key: string; // current path under photos/
  dir: string; // "people" or "people/anele"
  from: string;
  to: string;
  url: string; // the URL after the rename (a custom url: slug wins over the filename)
}

export interface Plan {
  renames: Rename[]; // every photo, renamed or not
  missingYear: string[]; // keys of photos with no year: renaming waits until they have one
}

const lc = (s: string) => s.toLowerCase();

// Every photo's name under the convention (format.ts). Numbers count per category, medium and year.
// A photo whose name already fits its sequence keeps it; the rest take the lowest free numbers, in the
// order the site shows them (layout order), hidden photos last.
export async function planNames(load: LoadModule, fmt: FormatModule): Promise<Plan> {
  const src = await load.loadPhotoSources();
  const shown = await load.loadPhotos();
  const renames: Rename[] = [];
  const missingYear: string[] = [];
  for (const c of src.categories) {
    const all = [...c.loose, ...c.projects.flatMap((p) => p.photos)];
    const order = shown.categories.find((x) => x.slug === c.slug)?.photos ?? [];
    const seen = new Set(order.map((p) => p.key));
    const photos = [...order, ...all.filter((p) => !seen.has(p.key))];

    const seqs = new Map(photos.map((p) => [p.key, p.year ? fmt.seqOf(p.medium, p.year) : undefined]));
    const taken = new Map<string, Set<number>>(); // sequence -> numbers in use
    const keeps = new Set<string>();
    for (const p of photos) {
      const now = fmt.parseName(p.file);
      const seq = seqs.get(p.key);
      if (!now || now.seq !== seq || taken.get(seq)?.has(now.n)) continue;
      taken.set(seq, (taken.get(seq) ?? new Set()).add(now.n));
      keeps.add(p.key);
    }
    for (const p of photos) {
      const seq = seqs.get(p.key);
      const dir = p.projectSlug ? `${p.category}/${p.projectSlug}` : p.category;
      let to = p.file;
      if (!seq) missingYear.push(p.key);
      else if (!keeps.has(p.key)) {
        const used = taken.get(seq) ?? new Set<number>();
        let n = 1;
        while (used.has(n)) n++;
        taken.set(seq, used.add(n));
        to = fmt.buildName(seq, n);
      }
      renames.push({ key: p.key, dir, from: p.file, to, url: `${c.url}${p.customSlug ? p.slug : fmt.slugFromFile(to)}/` });
    }
  }
  return { renames, missingYear };
}

const ymlPath = (dir: string) => join(ROOT, dir, dir.includes('/') ? 'project.yml' : 'category.yml');

function writeAtomic(path: string, text: string) {
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, text);
  renameSync(tmp, path);
}

// Renames every photo whose name differs from the plan. `writeLayout` writes layout.yml the way the
// Layout section does.
export function applyNames(plan: Plan, layout: Layout, writeLayout: (l: Layout) => void) {
  if (plan.missingYear.length)
    throw new Refused(`${plan.missingYear.length} photo(s) have no year yet; set one in Metadata first (e.g. photos/${plan.missingYear[0]}).`);
  const todo = plan.renames.filter((r) => r.from !== r.to);
  if (!todo.length) return { renamed: 0, originals: 0 };

  // Nothing may land on a file that stays: every photo is in the plan, so only stray JPEGs could.
  const byDir = new Map<string, Rename[]>();
  for (const r of todo) byDir.set(r.dir, [...(byDir.get(r.dir) ?? []), r]);
  for (const [dir, rs] of byDir) {
    const leaving = new Set(rs.map((r) => lc(r.from)));
    const staying = readdirSync(join(ROOT, dir)).filter((f) => !leaving.has(lc(f))).map(lc);
    const clash = rs.find((r) => staying.includes(lc(r.to)));
    if (clash) throw new Refused(`photos/${dir}/${clash.to} already exists; rename or remove it first.`);
  }

  // Two steps through temporary names, so swaps and case-only changes (A.JPG -> a.jpg) work.
  for (const r of todo) renameSync(join(ROOT, r.dir, r.from), join(ROOT, r.dir, `${r.from}.renaming`));
  for (const r of todo) renameSync(join(ROOT, r.dir, `${r.from}.renaming`), join(ROOT, r.dir, r.to));

  let originals = 0;
  for (const r of todo) {
    const from = join(ORIGINALS, r.dir, r.from);
    const to = join(ORIGINALS, r.dir, r.to);
    if (existsSync(from) && (lc(from) === lc(to) || !existsSync(to))) {
      renameSync(from, `${from}.renaming`);
      renameSync(`${from}.renaming`, to);
      originals++;
    }
  }

  // Folder ymls: rename the keys of the `photos:` block in place, keeping comments and order.
  for (const [dir, rs] of byDir) {
    const path = ymlPath(dir);
    if (!existsSync(path)) continue;
    const doc = parseDocument(readFileSync(path, 'utf8'));
    const photos = doc.get('photos', true);
    if (!isMap(photos)) continue;
    const map = new Map(rs.map((r) => [lc(r.from), r.to]));
    let changed = false;
    for (const pair of photos.items) {
      const k = isScalar(pair.key) ? String(pair.key.value) : String(pair.key);
      const to = map.get(lc(k));
      if (!to) continue;
      if (isScalar(pair.key)) pair.key.value = to;
      else pair.key = doc.createNode(to) as never;
      changed = true;
    }
    if (changed) writeAtomic(path, doc.toString());
  }

  // layout.yml: grids list filenames in their folder; Featured lists paths under photos/.
  const byKey = new Map(todo.map((r) => [lc(`${r.dir}/${r.from}`), `${r.dir}/${r.to}`]));
  const next: Layout = {};
  for (const [grid, g] of Object.entries(layout)) {
    const rename = (id: string) => {
      if (grid === 'featured') return byKey.get(lc(id)) ?? id;
      const to = byKey.get(lc(`${grid}/${id}`));
      return to ? to.slice(grid.length + 1) : id;
    };
    next[grid] = {};
    for (const view of ['desktop', 'mobile'] as const)
      if (g[view]) next[grid][view] = g[view]!.map((e) => ({ ...e, photo: rename(e.photo) }));
    if (g.hidden) next[grid].hidden = g.hidden.map(rename);
  }
  writeLayout(next);

  // selected.yml (Featured until layout.yml has a featured grid).
  const selected = join(ROOT, 'selected.yml');
  if (existsSync(selected)) {
    const doc = parseDocument(readFileSync(selected, 'utf8'));
    const seq = doc.contents;
    let changed = false;
    if (isSeq(seq))
      for (const item of seq.items)
        if (isScalar(item)) {
          const key = String(item.value).trim().replace(/^\/+|^photos\//g, '');
          const to = byKey.get(lc(key));
          if (to) {
            item.value = to;
            changed = true;
          }
        }
    if (changed) writeAtomic(selected, doc.toString());
  }

  return { renamed: todo.length, originals };
}
