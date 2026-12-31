// Studio's Layout section (dev only; served by src/integrations/photo-studio.ts at /__studio).
// Drag photos into columns, set S/M/L, hide photos, manage subcategories, save photos/layout.yml.
// Every change is run through the same place() the build uses. A change that leaves a gap is
// allowed while arranging but flagged (red tiles, a red dot in the nav); Save repair()s broken grids
// first and shows the result, and only a gap-free layout is ever written.

import {
  GAP_RATIO,
  VIEW,
  auto,
  place,
  repair,
  resolve,
  shortest,
  type Cols,
  type Entry,
  type Item,
  type View,
} from '../lib/photos/arrange';
import { initInbox, renderInbox, showInbox } from './inbox';
import { initMeta, metaDirty, renderMeta, resetMeta, showMeta } from './meta';
import { initNames, renderNames, showNames } from './names';
import { initUrls, renderUrls, showUrls } from './urls';

interface P {
  id: string; // as written in layout.yml for its grid
  key: string; // path under photos/
  aspect: number;
  color: string;
  category: string;
  url: string;
}
interface Grid {
  key: string;
  kind: 'featured' | 'category' | 'project';
  title: string;
  category?: string;
  folder?: string;
  name?: string; // project title
  description?: string;
  photos: P[]; // every photo in the folder, hidden ones too
}
type GridYml = Partial<Record<View, Entry[]>> & { hidden?: string[] };
type Layout = Record<string, GridYml>;
interface Data {
  grids: Grid[];
  all: P[];
  layout: Layout;
}
interface Cell {
  id: string;
  col: number; // 0-based
  span: number;
}
interface Work {
  2: Cell[];
  3: Cell[];
  hidden: string[]; // ids; always empty for Featured
}

const FRAME_W: Record<Cols, number> = { 2: 330, 3: 720 };
const other = (n: Cols): Cols => (n === 3 ? 2 : 3);
const app = document.getElementById('app')!;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const name = (id: string) => id.split('/').pop()!;
const lc = (s: string) => s.toLowerCase();

let data: Data;
let work = new Map<string, Work>();
let cur = 'people'; // Featured was retired from the site, so it isn't offered here
let view: Cols = 3;
let sel: string | null = null;
let message = '';
let bad = false;
let trayFilter = 'all';
let confirmDelete = false;
let busy = false;
const history: { key: string; w: string }[] = [];
// Tiles the last "Fix & save" shrank, as `${view}:${id}` per grid; highlighted until the next change.
let fixed = new Map<string, Set<string>>();

// Studio's sections. Each keeps its unsaved work in memory, so switching never loses anything.
const SECTIONS = { layout: 'Layout', metadata: 'Metadata', inbox: 'Inbox', names: 'Filenames', urls: 'URLs' } as const;
type Section = keyof typeof SECTIONS;
const fromHash = location.hash.slice(1);
let section: Section = fromHash in SECTIONS ? (fromHash as Section) : 'layout';
const sectionNav = () => `<h1>Studio</h1>
  <div class="sections" role="group" aria-label="Section">
    ${(Object.keys(SECTIONS) as Section[])
      .map((s) => `<button data-section="${s}" aria-pressed="${section === s}" class="${section === s ? 'on' : ''}">${SECTIONS[s]}</button>`)
      .join('')}
  </div>`;

// Inbox and Filenames change the photo folders. They wait while Layout or Metadata hold unsaved work
// (re-reading the folders would drop it), and afterwards both re-read on their next show.
let stale = false;
const layoutDirty = () => !!data && data.grids.some((g) => status(g.key) === 'changed');
const folderChanged = () => {
  stale = true;
  resetMeta();
};

// ---- lookups ------------------------------------------------------------------------------------

let allMap = new Map<string, P>();
const gridOf = (key: string) => data.grids.find((g) => g.key === key)!;
const isFeatured = (key: string) => key === 'featured';
function photo(key: string, id: string): P {
  return isFeatured(key) ? allMap.get(lc(id))! : gridOf(key).photos.find((p) => lc(p.id) === lc(id))!;
}
const items = (key: string, cells: Cell[]): Item[] =>
  cells.map((c) => ({ aspect: photo(key, c.id).aspect, col: c.col, span: c.span }));
const metrics = (n: Cols) => {
  const g = GAP_RATIO[n];
  const cw = FRAME_W[n] / (n + (n - 1) * g);
  return { cw, gap: g * cw, px: (k: number, m: number) => k * cw + m * g * cw };
};
const thumb = (p: P) => `/__studio/thumb?k=${encodeURIComponent(p.key)}`;
const pageUrl = (key: string) => {
  if (isFeatured(key)) return '/photo/';
  const [cat, proj] = key.split('/');
  return proj ? `/photo/${cat}/#${proj}` : `/photo/${cat}/`;
};
// The grids a photo in `key` can move to: the other grids of its category.
const siblings = (key: string) => {
  const cat = key.split('/')[0];
  return data.grids.filter((g) => g.key !== key && !isFeatured(g.key) && g.key.split('/')[0] === cat);
};

// ---- state --------------------------------------------------------------------------------------

function fromLayout(g: Grid): Work {
  const yml = data.layout[g.key];
  const hiddenSet = new Set((yml?.hidden ?? []).map(lc));
  const hidden = g.photos.filter((p) => hiddenSet.has(lc(p.id))).map((p) => p.id);
  // Featured never shows a hidden photo: it has no page.
  const allHidden = hiddenKeys(data.layout);
  const shown = g.photos.filter((p) => !hiddenSet.has(lc(p.id)) && !(isFeatured(g.key) && allHidden.has(lc(p.key))));
  const ids = shown.map((p) => p.id);
  const aspects = shown.map((p) => p.aspect);
  const w: Work = { 2: [], 3: [], hidden };
  for (const n of [2, 3] as Cols[]) {
    const { items } = resolve(ids, aspects, yml?.[VIEW[n]], n);
    w[n] = items.map((it) => ({ id: ids[it.i], col: it.col, span: it.span }));
  }
  return w;
}

function hiddenKeys(layout: Layout) {
  return new Set(
    Object.entries(layout).flatMap(([k, g]) => (isFeatured(k) ? [] : (g.hidden ?? []).map((f) => lc(`${k}/${f}`)))),
  );
}

const norm = (w: Work) =>
  JSON.stringify([
    ...[w[3], w[2]].map((l) => l.map((c) => [lc(c.id), c.col, c.span])),
    w.hidden.map(lc).sort(),
  ]);
function savedNorm(key: string): string | null {
  const yml = data.layout[key];
  if (!yml?.desktop || !yml?.mobile) return null;
  return JSON.stringify([
    ...[yml.desktop, yml.mobile].map((l) => l.map((e) => [lc(String(e.photo)), Number(e.col) - 1, Number(e.span ?? 1)])),
    (yml.hidden ?? []).map(lc).sort(),
  ]);
}
const status = (key: string): 'saved' | 'changed' | 'auto' => {
  const s = savedNorm(key);
  if (s === null) return 'auto';
  return s === norm(work.get(key)!) ? 'saved' : 'changed';
};

function snapshot(key = cur) {
  history.push({ key, w: JSON.stringify(work.get(key)) });
  if (history.length > 300) history.shift();
}
function commit(next: Work, note = '', isBad = false) {
  snapshot();
  work.set(cur, next);
  fixed.clear();
  say(note, isBad);
}
function say(text: string, isBad = false) {
  message = text;
  bad = isBad;
}
const firstError = (key: string, cells: Cell[], n: Cols) => {
  const e = place(items(key, cells), n).errors[0];
  return e ? `${name(cells[e.i].id)}: ${e.message}` : '';
};
const errorCount = (key: string, cells: Cell[], n: Cols) => place(items(key, cells), n).errors.length;
const brokenViews = (key: string) => ([3, 2] as Cols[]).filter((n) => errorCount(key, work.get(key)![n], n));
const anyBroken = () => [...work.keys()].some((k) => brokenViews(k).length);
const FIX_NOTE = 'Save will fix it by shrinking the photo.';

// Shrink the broken photos of every broken view of a Work (see repair()); the ids that shrank, per view.
function repaired(key: string, w: Work): { next: Work; shrunk: { n: Cols; id: string }[] } {
  const next: Work = { ...w, 2: [...w[2]], 3: [...w[3]] };
  const shrunk: { n: Cols; id: string }[] = [];
  for (const n of [3, 2] as Cols[]) {
    const { items: out, changed } = repair(items(key, w[n]), n);
    if (!changed.length) continue;
    next[n] = w[n].map((c, i) => ({ id: c.id, col: out[i].col, span: out[i].span }));
    for (const i of changed) shrunk.push({ n, id: w[n][i].id });
  }
  return { next, shrunk };
}

// Take photos out of a grid's layouts. Always allowed; a gap it leaves is flagged like any other.
function without(key: string, w: Work, ids: string[]): { next: Work; note: string } {
  const drop = new Set(ids.map(lc));
  const next: Work = { ...w, 2: w[2].filter((c) => !drop.has(lc(c.id))), 3: w[3].filter((c) => !drop.has(lc(c.id))) };
  const broken = ([2, 3] as Cols[]).filter((n) => errorCount(key, next[n], n));
  return { next, note: broken.length ? ` It leaves a gap in the ${broken.map((n) => VIEW[n]).join(' and ')} layout; ${FIX_NOTE}` : '' };
}
// Add photos at the end of both layouts, each in the shortest column (always gap-free).
function appended(key: string, w: Work, ids: string[]): Work {
  const next: Work = { ...w, 2: [...w[2]], 3: [...w[3]] };
  for (const n of [2, 3] as Cols[])
    for (const id of ids) next[n].push({ id, col: shortest(items(key, next[n]), n), span: 1 });
  return next;
}

// ---- actions ------------------------------------------------------------------------------------

function setSpan(id: string, span: number) {
  const w = work.get(cur)!;
  const cells = w[view].map((c) => (c.id === id ? { ...c, span, col: Math.min(c.col, view - span) } : c));
  const err = firstError(cur, cells, view);
  commit({ ...w, [view]: cells }, err ? `${['', 'S', 'M', 'L'][span]} breaks the grid here. ${err}. ${FIX_NOTE}` : '', !!err);
}

// Featured: remove from Featured. Elsewhere: hide (and take it out of Featured too).
function remove(id: string) {
  const { next, note } = without(cur, work.get(cur)!, [id]);
  if (isFeatured(cur)) {
    commit(next, `Removed ${name(id)} from Featured.${note}`, !!note);
  } else {
    const key = lc(`${cur}/${id}`);
    const f = work.get('featured');
    const inFeatured = f?.[3].find((c) => lc(c.id) === key);
    let featNote = '';
    if (f && inFeatured) {
      const out = without('featured', f, [inFeatured.id]);
      if (out.note) featNote = ` Featured now has a gap too; Save fixes it.`;
      snapshot('featured');
      work.set('featured', out.next);
    }
    commit(
      { ...next, hidden: [...next.hidden, id] },
      `Hid ${name(id)}${inFeatured ? ' (and took it out of Featured)' : ''}. It stays in the folder; drag it back from Hidden any time.${note}${featNote}`,
      !!(note || featNote),
    );
  }
  if (sel === id) sel = null;
}

// Re-place the current view in another order (its own, or the other view's): gap-free, sizes chosen.
function autoFrom(source: Cols) {
  const w = work.get(cur)!;
  const src = w[source];
  const ids = place(items(cur, src), source).order.map((j) => src[j].id);
  const placed = auto(ids.map((id) => photo(cur, id).aspect), view);
  commit({ ...w, [view]: placed.map((it, i) => ({ id: ids[i], col: it.col, span: it.span })) });
}

function buildLayout(): Layout {
  const layout: Layout = {};
  const entries = (cells: Cell[]) =>
    cells.map((c) => ({ photo: c.id, col: c.col + 1, ...(c.span > 1 && { span: c.span }) }));
  for (const [key, w] of work) {
    layout[key] = { desktop: entries(w[3]), mobile: entries(w[2]) };
    if (w.hidden.length) layout[key].hidden = [...w.hidden];
  }
  return layout;
}

async function post(path: string, body: unknown) {
  const res = await fetch(path, { method: 'POST', body: JSON.stringify(body) });
  return { ok: res.ok, out: await res.json() };
}

// Repair every broken grid in memory and show it; nothing is written until the next Save.
function fixAll() {
  fixed = new Map();
  let count = 0;
  for (const [key, w] of work) {
    if (!brokenViews(key).length) continue;
    const { next, shrunk } = repaired(key, w);
    snapshot(key);
    work.set(key, next);
    fixed.set(key, new Set(shrunk.map((s) => `${s.n}:${s.id}`)));
    count += shrunk.length;
  }
  const grids = [...fixed.keys()];
  const where = grids.map((k) => gridOf(k)?.title ?? k).join(', ');
  say(
    `Fixed ${count} photo${count === 1 ? '' : 's'} in ${where} by shrinking ${count === 1 ? 'it' : 'them'} (outlined). ` +
      'Check it, then click Save to write layout.yml, or Undo to go back.',
  );
  if (grids.length && !grids.includes(cur)) cur = grids[0];
  render();
}

async function save() {
  if (anyBroken()) return fixAll();
  say('Saving…');
  render();
  try {
    const layout = buildLayout();
    const { ok, out } = await post('/__studio/api/save', { layout });
    if (!ok) say(`Not saved: ${(out.problems ?? []).join(' · ')}`, true);
    else {
      data.layout = layout;
      say('Saved to photos/layout.yml. Open gallery tabs reload on their own.');
    }
  } catch (e) {
    say(`Not saved: ${(e as Error).message}`, true);
  }
  render();
}

// File operations (projects, moving photos). They send the layout as it should be afterwards,
// which saves any other unsaved arranging too, then reload everything from disk.
async function op(body: Record<string, unknown>, layout: Layout, done: string, goTo?: (out: any) => string) {
  if (busy) return;
  // The op writes every grid's layout and then reloads from disk, which would drop broken work.
  if (anyBroken()) return say('Some grids have gaps (red dot). Click Fix & save first, then try again.', true), render();
  busy = true;
  say('Working…');
  render();
  try {
    const { ok, out } = await post('/__studio/api/op', { ...body, layout });
    if (!ok) say(`Didn’t work: ${(out.problems ?? []).join(' · ')}`, true);
    else {
      await reload();
      if (goTo) cur = goTo(out);
      if (!data.grids.some((g) => g.key === cur)) cur = cur.split('/')[0];
      sel = null;
      say(
        out.problems?.length
          ? `${done} But layout.yml wasn’t updated: ${out.problems.join(' · ')}`
          : `${done} Saved.`,
        !!out.problems?.length,
      );
    }
  } catch (e) {
    say(`Didn’t work: ${(e as Error).message}`, true);
  }
  busy = false;
  render();
}

function moveTo(id: string, to: string) {
  const from = cur;
  if (anyBroken()) return say('Some grids have gaps (red dot). Click Fix & save first, then try again.', true), render();
  // Taking the photo out can leave a gap, and this writes the grid straight away, so repair it now.
  const { next: srcNext, shrunk } = repaired(from, without(from, work.get(from)!, [id]).next);
  const layout = buildLayout();
  layout[from] = toYml(srcNext);
  // The photo arrives at the end of the target grid, one column wide.
  const target = work.get(to)!;
  const added = appended(to, target, [id]);
  layout[to] = toYml(added);
  // Featured refers to it by path, which changes.
  const [oldKey, newKey] = [`${from}/${id}`, `${to}/${id}`];
  for (const v of ['desktop', 'mobile'] as const)
    layout.featured?.[v]?.forEach((e) => lc(e.photo) === lc(oldKey) && (e.photo = newKey));
  const toTitle = gridOf(to).title;
  const fix = shrunk.length
    ? ` To close the gap it left, ${[...new Set(shrunk.map((s) => name(s.id)))].join(', ')} shrank to fit.`
    : '';
  void op({ op: 'move', from, to, file: id }, layout, `Moved ${name(id)} to ${toTitle}; it’s at the end of that grid.${fix}`);
}

function toYml(w: Work): GridYml {
  const entries = (cells: Cell[]) =>
    cells.map((c) => ({ photo: c.id, col: c.col + 1, ...(c.span > 1 && { span: c.span }) }));
  return { desktop: entries(w[3]), mobile: entries(w[2]), ...(w.hidden.length && { hidden: [...w.hidden] }) };
}

function createProject(category: string, title: string) {
  if (!title.trim()) return say('Type a name for the new subcategory first.', true), render();
  void op({ op: 'create', category, title }, buildLayout(), `Created “${title.trim()}”. Use “Move to” on a photo to fill it.`, (out) => out.created);
}

function renameProject(key: string, title: string, description: string) {
  void op({ op: 'rename', grid: key, title, description }, buildLayout(), `Renamed to “${title.trim()}”.`, () => key);
}

function deleteProject(key: string) {
  const g = gridOf(key);
  const cat = key.split('/')[0];
  const w = work.get(key)!;
  const layout = buildLayout();
  delete layout[key];
  // Its photos join the category's own grid: visible ones at the end, hidden ones still hidden.
  const visible = place(items(key, w[3]), 3).order.map((j) => w[3][j].id);
  const catWork = appended(cat, { ...work.get(cat)!, hidden: [...work.get(cat)!.hidden, ...w.hidden] }, visible);
  layout[cat] = toYml(catWork);
  for (const v of ['desktop', 'mobile'] as const)
    layout.featured?.[v]?.forEach((e) => {
      if (lc(e.photo).startsWith(lc(`${key}/`))) e.photo = `${cat}/${e.photo.slice(key.length + 1)}`;
    });
  void op(
    { op: 'delete', grid: key },
    layout,
    `Deleted “${g.name}”. Its ${g.photos.length} photo(s) moved to ${gridOf(cat).title}, at the end of the grid.`,
    () => cat,
  );
}

async function reload() {
  data = await (await fetch('/__studio/api/data')).json();
  allMap = new Map(data.all.map((p) => [lc(p.id), p]));
  work = new Map(data.grids.map((g) => [g.key, fromLayout(g)]));
  history.length = 0;
}

// ---- rendering ----------------------------------------------------------------------------------

function frameHtml(n: Cols, cells: Cell[], opts: { active: boolean; dragId?: string }) {
  const { px, cw, gap } = metrics(n);
  const p = place(items(cur, cells), n);
  const errAt = new Map(p.errors.map((e) => [e.i, e.message]));
  const fixedHere = fixed.get(cur);
  const tiles = p.tiles
    .map((t, j) => {
      const c = cells[j];
      const ph = photo(cur, c.id);
      const isSel = opts.active && sel === c.id;
      const cls = [
        'tile',
        isSel && 'sel',
        errAt.has(j) && 'err',
        fixedHere?.has(`${n}:${c.id}`) && 'fixed',
        c.id === opts.dragId && 'dragging',
      ].filter(Boolean);
      const style = [
        `left:${t.x * (cw + gap)}px`,
        `top:${px(t.k, t.m)}px`,
        `width:${t.s * cw + (t.s - 1) * gap}px`,
        `height:${px(t.hk, t.hm)}px`,
        `background-color:${ph.color}`,
        `background-image:url('${thumb(ph)}')`,
      ].join(';');
      const tools = isSel
        ? `<div class="sizes">${[1, 2, 3]
            .filter((s) => s <= n)
            .map((s) => `<button data-span="${s}" class="${c.span === s ? 'on' : ''}" title="Span ${s} column${s > 1 ? 's' : ''}">${'SML'[s - 1]}</button>`)
            .join('')}${
            isFeatured(cur)
              ? '<button data-remove title="Remove from Featured (Delete)">×</button>'
              : '<button data-remove title="Hide from the site; the file stays (Delete)">Hide</button>'
          }</div>${
            isFeatured(cur) || !siblings(cur).length
              ? ''
              : `<select class="move" data-move title="Move the file to another grid in this category"><option value="">Move to…</option>${siblings(cur)
                  .map((g) => `<option value="${esc(g.key)}">${esc(g.kind === 'category' ? `${g.title} (no subcategory)` : g.name!)}</option>`)
                  .join('')}</select>`
          }`
        : '';
      const trim = t.trim > 0.005 ? `<span class="trim" title="Cropped to level the columns">−${Math.round(t.trim * 100)}%</span>` : '';
      const tip = errAt.has(j) ? `${name(c.id)}: ${errAt.get(j)}. ${FIX_NOTE}` : name(c.id);
      return `<div class="${cls.join(' ')}" data-id="${esc(c.id)}" ${opts.active ? 'data-drag' : ''} title="${esc(tip)}" style="${style}">${trim}${tools}</div>`;
    })
    .join('');
  const h = Math.max(px(p.hk, p.hm - 1), 80);
  const cols = Array.from({ length: n }, (_, c) => `<div class="colguide" style="left:${c * (cw + gap)}px;width:${cw}px"></div>`).join('');
  const empty = cells.length ? '' : `<p class="empty">${isFeatured(cur) ? 'Drag photos in from the right.' : 'No photos here yet. Use “Move to” on a photo in another grid of this category.'}</p>`;
  return `<div class="canvas" data-canvas="${n}" style="width:${FRAME_W[n]}px;height:${h}px">${cols}${tiles}${empty}</div>`;
}

function framesHtml(drag?: { cells: Cell[] | null; id: string }) {
  const w = work.get(cur)!;
  return ([3, 2] as Cols[])
    .map((n) => {
      const active = n === view;
      const cells = active && drag?.cells ? drag.cells : w[n];
      return `<section class="frame ${active ? 'active' : ''}" data-frame="${n}">
        <h2>${n === 3 ? 'Desktop · 3 columns' : 'Mobile · 2 columns'}${active ? '' : ' <span>(click to edit)</span>'}</h2>
        ${frameHtml(n, cells, { active, dragId: drag?.id })}
      </section>`;
    })
    .join('');
}

function trayHtml() {
  let list: P[];
  let head: string;
  let hint: string;
  if (isFeatured(cur)) {
    const inFeatured = new Set(work.get('featured')![3].map((c) => lc(c.id)));
    const hidden = hiddenKeys(buildLayout());
    const cats = [...new Set(data.all.map((p) => p.category))];
    list = data.all.filter(
      (p) => !inFeatured.has(lc(p.id)) && !hidden.has(lc(p.key)) && (trayFilter === 'all' || p.category === trayFilter),
    );
    head = `<h2>Not featured</h2><select data-filter>${['all', ...cats]
      .map((c) => `<option ${c === trayFilter ? 'selected' : ''}>${c}</option>`)
      .join('')}</select>`;
    hint = 'Drag a photo into the grid to feature it. Drag one out of the grid onto this panel to remove it. Hidden photos aren’t offered.';
  } else {
    const hidden = new Set(work.get(cur)!.hidden.map(lc));
    list = gridOf(cur).photos.filter((p) => hidden.has(lc(p.id)));
    head = `<h2>Hidden (${list.length})</h2>`;
    hint = 'Hidden photos stay in the folder but get no page and can’t be featured. Drag a photo here to hide it; drag it back into the grid to show it again.';
  }
  return `<aside class="tray" data-tray>
    ${head}
    <p class="hint">${hint}</p>
    <div class="titems">${list
      .map(
        (p) =>
          `<div class="titem" data-drag data-id="${esc(p.id)}" title="${esc(p.key)}" style="aspect-ratio:${p.aspect};background-color:${p.color};background-image:url('${thumb(p)}')"></div>`,
      )
      .join('')}</div>
  </aside>`;
}

function navHtml() {
  const item = (x: Grid, label: string, cls = '') => {
    const s = brokenViews(x.key).length ? 'broken' : status(x.key);
    const tip = { auto: 'not arranged yet: automatic layout', changed: 'unsaved changes', broken: 'has gaps; Save fixes them', saved: '' }[s];
    return `<button data-grid="${esc(x.key)}" class="${cls} ${x.key === cur ? 'on' : ''}">${esc(label)}${
      s === 'saved' ? '' : `<i class="dot ${s}" title="${tip}"></i>`
    }</button>`;
  };
  const cats = data.grids.filter((g) => g.kind === 'category');
  return `<nav class="grids">
    ${sectionNav()}
    ${cats
      .map(
        (c) => `<div class="cat">
        ${item(c, c.title)}
        ${data.grids
          .filter((g) => g.kind === 'project' && g.category === c.key)
          .map((g) => item(g, g.name!, 'sub'))
          .join('')}
        <form class="newsub" data-new="${esc(c.key)}"><input name="title" placeholder="+ New subcategory" aria-label="New subcategory in ${esc(c.title)}"></form>
      </div>`,
      )
      .join('')}
    <p class="legend"><i class="dot auto"></i> automatic <i class="dot changed"></i> unsaved <i class="dot broken"></i> gaps</p>
  </nav>`;
}

function projectHtml(g: Grid) {
  if (g.kind !== 'project') return '';
  return `<form class="project" data-project>
    <label>Name <input name="title" value="${esc(g.name ?? '')}" required></label>
    <label class="wide">Description <input name="description" value="${esc(g.description ?? '')}" placeholder="Optional, shown beside the photos"></label>
    <button type="submit">Save name</button>
    <button type="button" data-act="delete" class="${confirmDelete ? 'danger' : ''}" title="Moves its photos into ${esc(gridOf(g.category!).title)}; nothing is deleted except the empty folder">${
      confirmDelete ? 'Click again to delete' : 'Delete subcategory'
    }</button>
    <span class="folder">photos/${esc(g.key)}/</span>
  </form>`;
}

function render() {
  if (section === 'metadata') return renderMeta();
  if (section === 'inbox') return renderInbox();
  if (section === 'names') return renderNames();
  if (section === 'urls') return renderUrls();
  const g = gridOf(cur);
  const w = work.get(cur)!;
  const errs = ([3, 2] as Cols[]).map((n) => ({ n, count: errorCount(cur, w[n], n) })).filter((e) => e.count);
  const err = errs.length
    ? `${errs.map((e) => `${e.count} photo${e.count === 1 ? '' : 's'} in ${VIEW[e.n]}`).join(' and ')} break the grid (red). ` +
      'Keep arranging; Save will fix them by shrinking, and shows you the result first.'
    : '';
  const note = err && !message ? err : message;
  const broken = anyBroken();
  const unsaved = data.grids.filter((x) => status(x.key) !== 'saved').length;
  const active = document.activeElement as HTMLInputElement | null;
  const focusName = active?.closest('form')?.dataset.new;
  app.innerHTML = `
  <div class="shell with-tray">
    ${navHtml()}
    <main>
      <header>
        <h2>${esc(g.title)} <a href="${pageUrl(cur)}" target="_blank" rel="noopener">open page ↗</a></h2>
        <div class="tabs">
          <button data-view="3" class="${view === 3 ? 'on' : ''}">Desktop (3)</button>
          <button data-view="2" class="${view === 2 ? 'on' : ''}">Mobile (2)</button>
        </div>
        <div class="tools">
          <button data-act="auto" title="Re-place this view gap-free, keeping its order">Auto-fill</button>
          <button data-act="copy" title="Use the ${VIEW[other(view)]} order for this view, placed gap-free">Copy ${VIEW[other(view)]} order</button>
          <button data-act="undo" ${history.some((h) => h.key === cur) ? '' : 'disabled'}>Undo</button>
          <button data-act="revert" title="Back to what layout.yml says">Revert</button>
          <button data-act="save" class="primary" ${(unsaved || broken) && !busy ? '' : 'disabled'} title="${
            broken ? 'Shrinks the photos that break a grid and shows the result; click Save again to write it' : 'Write photos/layout.yml'
          }">${broken ? 'Fix & save' : 'Save'}${unsaved ? ` (${unsaved})` : ''}</button>
        </div>
      </header>
      ${projectHtml(g)}
      <p class="msg ${bad || (err && !message) ? 'bad' : ''}" aria-live="polite">${esc(
        note ||
          'Drag photos between columns; drop onto the middle of another photo to swap the two. Click one to resize (S/M/L), hide it, or move it to another subcategory. Cropped tiles show how much was trimmed to level the columns.',
      )}</p>
      <div class="frames" data-frames>${framesHtml()}</div>
    </main>
    ${trayHtml()}
  </div>`;
  if (focusName) app.querySelector<HTMLInputElement>(`form[data-new="${focusName}"] input`)?.focus();
}

const renderFrames = (drag?: { cells: Cell[] | null; id: string }) => {
  const el = app.querySelector('[data-frames]');
  if (el) el.innerHTML = framesHtml(drag);
};

// ---- drag and drop ------------------------------------------------------------------------------

interface Drag {
  id: string;
  fromGrid: boolean;
  x0: number;
  y0: number;
  started: boolean;
  ghost?: HTMLElement;
  cells: Cell[] | null; // the layout a drop here would make (null: not over the grid)
  removing: boolean;
}
let drag: Drag | null = null;

interface Candidate {
  cells: Cell[];
  error: string; // why it breaks the grid, '' if it doesn't
  swapWith?: string;
}

// What a drop at (x, y) in the active canvas does. Over the middle half of another photo (when the
// dragged one is already in the grid): swap the two, each taking the other's place and size.
// Otherwise insert it under the pointer's column(s), before the first photo there whose middle is
// below the pointer. Either may break the grid; that's flagged, not refused.
function candidate(id: string, x: number, y: number, fromGrid: boolean): Candidate {
  const n = view;
  const list = work.get(cur)![n];
  const { cw, gap, px } = metrics(n);
  if (fromGrid) {
    const all = place(items(cur, list), n);
    const j = all.tiles.findIndex((t, j) => {
      if (list[j].id === id) return false;
      const left = t.x * (cw + gap);
      const top = px(t.k, t.m);
      const h = px(t.hk, t.hm);
      return x >= left && x <= left + t.s * cw + (t.s - 1) * gap && y >= top + h / 4 && y <= top + (3 * h) / 4;
    });
    if (j >= 0) {
      const other = list[j].id;
      const cells = list.map((c) => (c.id === id ? { ...c, id: other } : c.id === other ? { ...c, id } : c));
      return { cells, error: firstError(cur, cells, n), swapWith: other };
    }
  }
  const base = list.filter((c) => c.id !== id);
  const span = Math.min(list.find((c) => c.id === id)?.span ?? 1, n);
  const col = Math.max(0, Math.min(n - span, Math.floor(x / (cw + gap) - (span - 1) / 2)));
  const p = place(items(cur, base), n);
  let at = base.length;
  p.tiles.forEach((t, j) => {
    const overlaps = t.x < col + span && t.x + t.s > col;
    if (overlaps && px(t.k, t.m) + px(t.hk, t.hm) / 2 > y) at = Math.min(at, j);
  });
  const cells = [...base.slice(0, at), { id, col, span }, ...base.slice(at)];
  return { cells, error: firstError(cur, cells, n) };
}

app.addEventListener('pointerdown', (e) => {
  const t = (e.target as HTMLElement).closest<HTMLElement>('[data-drag]');
  if (!t || (e.target as HTMLElement).closest('button, select, input') || e.button !== 0 || busy) return;
  e.preventDefault();
  drag = { id: t.dataset.id!, fromGrid: t.classList.contains('tile'), x0: e.clientX, y0: e.clientY, started: false, cells: null, removing: false };
});

addEventListener('pointermove', (e) => {
  if (!drag) return;
  if (!drag.started) {
    if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 5) return;
    drag.started = true;
    const p = photo(cur, drag.id);
    drag.ghost = Object.assign(document.createElement('div'), { className: 'ghost' });
    Object.assign(drag.ghost.style, { backgroundImage: `url('${thumb(p)}')`, aspectRatio: String(p.aspect) });
    document.body.append(drag.ghost);
    document.body.classList.add('is-dragging');
  }
  drag.ghost!.style.transform = `translate(${e.clientX + 12}px, ${e.clientY + 12}px)`;

  const canvas = app.querySelector<HTMLElement>(`[data-canvas="${view}"]`)!;
  const r = canvas.getBoundingClientRect();
  const over = e.clientX >= r.left - 20 && e.clientX <= r.right + 20 && e.clientY >= r.top - 40 && e.clientY <= r.bottom + 200;
  const tray = app.querySelector<HTMLElement>('[data-tray]');
  const tr = tray?.getBoundingClientRect();
  drag.removing = !!(drag.fromGrid && tr && e.clientX >= tr.left);
  tray?.classList.toggle('drop', drag.removing);

  if (over && !drag.removing) {
    const { cells, error, swapWith } = candidate(drag.id, e.clientX - r.left, e.clientY - r.top, drag.fromGrid);
    drag.cells = cells;
    renderFrames({ cells, id: drag.id });
    app.querySelector(`[data-canvas="${view}"]`)!.classList.toggle('warn', !!error);
    const what = swapWith ? `Drop to swap with ${name(swapWith)}.` : 'Drop to place it here.';
    setMsg(error ? `${what} It breaks the grid: ${error}. ${FIX_NOTE}` : what, !!error);
  } else {
    if (drag.cells) renderFrames({ cells: null, id: drag.id });
    drag.cells = null;
    setMsg(
      drag.removing ? (isFeatured(cur) ? 'Drop to remove it from Featured.' : 'Drop to hide it from the site (the file stays).') : 'Drag over the grid to place it.',
      false,
    );
  }
});

function setMsg(text: string, isBad: boolean) {
  const el = app.querySelector('.msg');
  if (!el) return;
  el.textContent = text;
  el.classList.toggle('bad', isBad);
}

addEventListener('pointerup', () => {
  const d = drag;
  drag = null;
  if (!d) return;
  d.ghost?.remove();
  document.body.classList.remove('is-dragging');
  if (!d.started) {
    if (d.fromGrid) sel = sel === d.id ? null : d.id;
    say('');
    return render();
  }
  if (d.removing) {
    remove(d.id);
  } else if (d.cells) {
    const w = work.get(cur)!;
    const next: Work = { ...w, [view]: d.cells };
    const isNew = !w[view].some((c) => c.id === d.id);
    if (isNew) {
      // A photo is in both layouts or neither: add it to the end of the other one too.
      const m = other(view);
      next[m] = [...w[m], { id: d.id, col: shortest(items(cur, w[m]), m), span: 1 }];
      next.hidden = w.hidden.filter((h) => h !== d.id);
    }
    const what = isFeatured(cur) ? `Featured ${name(d.id)}` : `${name(d.id)} is shown again`;
    const err = firstError(cur, d.cells, view);
    const warn = err ? ` This breaks the grid (${err}). ${FIX_NOTE}` : '';
    commit(next, (isNew ? `${what}; it was also added at the end of the ${VIEW[other(view)]} layout.` : '') + warn, !!err);
    sel = d.id;
  } else say('');
  render();
});

// ---- clicks, forms and keys ---------------------------------------------------------------------

// Registered before the section handlers below, so a switch is seen by the new section only.
initMeta({ app, nav: sectionNav, active: () => section === 'metadata' });
initInbox({
  app,
  nav: sectionNav,
  active: () => section === 'inbox',
  blocked: () => (layoutDirty() ? 'Layout has unsaved changes: save or revert them first, then file photos.' : ''),
  changed: folderChanged,
});
initUrls({ app, nav: sectionNav, active: () => section === 'urls', changed: folderChanged });
initNames({
  app,
  nav: sectionNav,
  active: () => section === 'names',
  blocked: () =>
    layoutDirty()
      ? 'Layout has unsaved changes: save or revert them before renaming.'
      : metaDirty()
        ? 'Metadata has unsaved changes: save or revert them before renaming (names are built from saved metadata).'
        : '',
  changed: folderChanged,
});
app.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-section]');
  if (!b || busy || b.dataset.section === section) return;
  section = b.dataset.section as Section;
  window.history.replaceState(null, '', `#${section}`); // plain `history` here is the undo list
  if (section === 'metadata') void showMeta();
  else if (section === 'inbox') void showInbox();
  else if (section === 'names') void showNames();
  else if (section === 'urls') void showUrls();
  else if (stale) void reload().then(() => ((stale = false), render()));
  else if (data) render();
});

app.addEventListener('click', (e) => {
  if (section !== 'layout') return;
  const t = e.target as HTMLElement;
  const b = t.closest<HTMLElement>('button');
  const frame = t.closest<HTMLElement>('[data-frame]');
  if (busy || t.closest('select, input')) return;
  if (b?.dataset.act !== 'delete') confirmDelete = false;
  if (b?.dataset.grid) {
    cur = b.dataset.grid;
    sel = null;
    say('');
  } else if (b?.dataset.view) {
    view = Number(b.dataset.view) as Cols;
    sel = null;
    say('');
  } else if (b?.dataset.span) setSpan(sel!, Number(b.dataset.span));
  else if (b?.hasAttribute('data-remove')) remove(sel!);
  else if (b?.dataset.act === 'auto') autoFrom(view);
  else if (b?.dataset.act === 'copy') autoFrom(other(view));
  else if (b?.dataset.act === 'undo') undo();
  else if (b?.dataset.act === 'revert') commit(fromLayout(gridOf(cur)), 'Reverted to layout.yml.');
  else if (b?.dataset.act === 'save') return void save();
  else if (b?.dataset.act === 'delete') {
    if (!confirmDelete) {
      confirmDelete = true;
      say(`Deleting “${gridOf(cur).name}” moves its photos into ${gridOf(cur.split('/')[0]).title} and removes the empty folder. No photos are deleted.`);
    } else {
      confirmDelete = false;
      return void deleteProject(cur);
    }
  } else if (frame && !frame.classList.contains('active')) {
    view = Number(frame.dataset.frame) as Cols;
    sel = null;
  } else return;
  render();
});

app.addEventListener('change', (e) => {
  if (section !== 'layout') return;
  const t = e.target as HTMLSelectElement;
  if (t.matches('[data-filter]')) {
    trayFilter = t.value;
    render();
  } else if (t.matches('[data-move]') && t.value && sel) moveTo(sel, t.value);
});

app.addEventListener('submit', (e) => {
  e.preventDefault();
  if (section !== 'layout') return;
  const form = e.target as HTMLFormElement;
  const f = new FormData(form);
  if (form.dataset.new) createProject(form.dataset.new, String(f.get('title') ?? ''));
  else if (form.matches('[data-project]')) renameProject(cur, String(f.get('title') ?? ''), String(f.get('description') ?? ''));
});

function undo() {
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i].key !== cur) continue;
    work.set(cur, JSON.parse(history.splice(i, 1)[0].w));
    fixed.clear();
    say('Undone.');
    return;
  }
}

addEventListener('keydown', (e) => {
  if (section !== 'layout') return;
  if ((e.target as HTMLElement).closest('input, select, textarea')) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    undo();
  } else if (e.key === 'Escape') {
    sel = null;
    confirmDelete = false;
    say('');
  } else if ((e.key === 'Delete' || e.key === 'Backspace') && sel) remove(sel);
  else if (sel && ['1', '2', '3'].includes(e.key) && Number(e.key) <= view) setSpan(sel, Number(e.key));
  else return;
  render();
});

addEventListener('beforeunload', (e) => {
  if ((data && data.grids.some((g) => status(g.key) === 'changed')) || metaDirty()) e.preventDefault();
});

// ---- start --------------------------------------------------------------------------------------

(async () => {
  if (section === 'metadata') void showMeta(); // the layout data loads behind it
  else if (section === 'inbox') void showInbox();
  else if (section === 'names') void showNames();
  else if (section === 'urls') void showUrls();
  await reload();
  if (section !== 'layout') return;
  render();
  if (data.grids.some((g) => status(g.key) === 'auto')) {
    say('Grids marked ● aren’t in layout.yml yet and show their automatic layout. Save to keep them as shown.');
    render();
  }
})();
