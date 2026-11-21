// Grid placement, shared by the build (load.ts, Grid.astro) and the dev-only Studio layout tool
// (src/studio/main.ts), so the site shows exactly what Studio showed. Pure; no Node APIs.
//
// A layout is a list of items in stacking order. Each item names its column and how many columns
// it spans; its top is the bottom of the column(s) under it. Nothing is reordered or moved.
//
// A photo spanning several columns needs them level, or it leaves a hole. If they're uneven, the
// last photo in each taller column is trimmed (cropped from the bottom edge, top/bottom centred by
// object-fit) down to the lowest one, but only by up to MAX_TRIM of its height, and only if that
// photo sits wholly inside the span. Otherwise the layout has an error: Studio flags it while you
// arrange and repair()s it before saving, and the build warns and leaves the hole rather than
// reinterpret the layout.
//
// Heights mix column widths and gaps (a two-column photo is 2 columns + 1 gap wide), so lengths
// are kept as k columns + m gaps, which photography.css evaluates exactly at any grid width.

export const COLUMN_COUNTS = [2, 3] as const; // phones, everything wider
export type Cols = (typeof COLUMN_COUNTS)[number];
export type View = 'mobile' | 'desktop';
export const VIEW: Record<Cols, View> = { 2: 'mobile', 3: 'desktop' };
export const MAX_TRIM = 0.15;
export const WIDE = 1.2; // aspect ratio from which auto() lets a photo span two columns

// Gap as a fraction of a column at a typical grid width (343px phone grid with 8px gaps; ~1000px
// desktop grid with 14px gaps). Only used to compare heights and measure trims.
export const GAP_RATIO: Record<Cols, number> = { 2: 8 / 167.5, 3: 14 / 324 };

const EPS = 1e-6;

export interface Item {
  aspect: number; // width / height
  col: number; // 0-based, leftmost column of the photo
  span: number; // 1..n
}

export interface Tile {
  x: number; // column
  s: number; // span
  k: number; // top: k columns + m gaps
  m: number;
  hk: number; // height as shown: hk columns + hm gaps (less than natural when trimmed)
  hm: number;
  trim: number; // fraction of the natural height cropped away, 0 if none
}

export interface Placement {
  tiles: Tile[]; // aligned with the items
  hk: number; // grid height: the tallest column, including one trailing gap
  hm: number;
  order: number[]; // item indices in reading order (top to bottom, then left to right)
  errors: { i: number; message: string }[];
}

const r5 = (v: number) => +v.toFixed(5);

export function place(items: Item[], n: Cols): Placement {
  const g = GAP_RATIO[n];
  const v = (k: number, m: number) => k + m * g;
  const bk = new Array<number>(n).fill(0); // column bottoms, including the gap below the last photo
  const bm = new Array<number>(n).fill(0);
  const last = new Array<number>(n).fill(-1); // item whose bottom is the column's bottom
  const bottom = (c: number) => v(bk[c], bm[c]);
  const tiles: Tile[] = [];
  const errors: Placement['errors'] = [];

  items.forEach((it, i) => {
    const s = Math.max(1, Math.min(Math.round(it.span) || 1, n));
    const x = Math.max(0, Math.min(Math.round(it.col) || 0, n - s));
    if (s !== it.span || x !== it.col)
      errors.push({ i, message: `column ${it.col + 1} with span ${it.span} doesn't fit ${n} columns` });

    const cols = Array.from({ length: s }, (_, j) => x + j);
    let lo = cols[0];
    let hi = cols[0];
    for (const c of cols) {
      if (bottom(c) < bottom(lo) - EPS) lo = c;
      if (bottom(c) > bottom(hi) + EPS) hi = c;
    }
    let top = lo;

    if (s > 1 && bottom(hi) - bottom(lo) > EPS) {
      // Level the span by trimming the last photo of each taller column.
      const victims = [...new Set(cols.filter((c) => bottom(c) - bottom(lo) > EPS).map((c) => last[c]))];
      const plan: { t: number; hk: number; hm: number; trim: number }[] = [];
      let problem: string | undefined;
      for (const t of victims) {
        const tile = tiles[t];
        if (!tile || tile.x < x || tile.x + tile.s > x + s) {
          problem = 'the photo above it reaches outside these columns, so the columns can’t be levelled';
          break;
        }
        const natural = v(tile.s / items[t].aspect, (tile.s - 1) / items[t].aspect);
        const hk = bk[lo] - tile.k;
        const hm = bm[lo] - tile.m - 1;
        const trim = 1 - v(hk, hm) / natural;
        if (trim > MAX_TRIM + EPS) {
          problem = `levelling the columns would crop a photo by ${Math.round(trim * 100)}% (max ${MAX_TRIM * 100}%)`;
          break;
        }
        plan.push({ t, hk, hm, trim });
      }
      if (problem) {
        errors.push({ i, message: problem });
        top = hi; // leave the hole
      } else {
        for (const p of plan) {
          const tile = tiles[p.t];
          Object.assign(tile, { hk: p.hk, hm: p.hm, trim: Math.max(0, p.trim) });
          for (let c = tile.x; c < tile.x + tile.s; c++) {
            bk[c] = bk[lo];
            bm[c] = bm[lo];
          }
        }
      }
    }

    const [tk, tm] = [bk[top], bm[top]];
    const a = it.aspect;
    tiles.push({ x, s, k: tk, m: tm, hk: s / a, hm: (s - 1) / a, trim: 0 });
    for (const c of cols) {
      bk[c] = tk + s / a;
      bm[c] = tm + (s - 1) / a + 1;
      last[c] = i;
    }
  });

  let tallest = 0;
  for (let c = 1; c < n; c++) if (bottom(c) > bottom(tallest)) tallest = c;
  const order = tiles
    .map((_, i) => i)
    .sort((a, b) => v(tiles[a].k, tiles[a].m) - v(tiles[b].k, tiles[b].m) || tiles[a].x - tiles[b].x);
  for (const t of tiles) for (const key of ['k', 'm', 'hk', 'hm', 'trim'] as const) t[key] = r5(t[key]);
  return { tiles, hk: r5(bk[tallest]), hm: r5(bm[tallest]), order, errors };
}

// The column a new single-column photo would land highest in (leftmost on ties).
export function shortest(items: Item[], n: Cols): number {
  const g = GAP_RATIO[n];
  const b = new Array<number>(n).fill(0);
  const { tiles } = place(items, n);
  tiles.forEach((t) => {
    for (let c = t.x; c < t.x + t.s; c++) b[c] = t.k + t.hk + (t.m + t.hm + 1) * g;
  });
  let best = 0;
  for (let c = 1; c < n; c++) if (b[c] < b[best] - EPS) best = c;
  return best;
}

// Make a layout gap-free without reordering it: each broken photo, first to last, keeps its column
// and shrinks (L to M to S) until it fits. Photos above it never change, and a one-column photo
// never needs levelling, so this always ends. `changed`: indices of the photos that shrank.
export function repair(items: Item[], n: Cols): { items: Item[]; changed: number[] } {
  const out = items.map((it) => ({ ...it }));
  const changed = new Set<number>();
  for (let e = place(out, n).errors[0]; e; e = place(out, n).errors[0]) {
    const it = out[e.i];
    const from = Math.max(1, Math.min(Math.round(it.span) || 1, n));
    for (let span = from - 1; span >= 1; span--) {
      const col = Math.max(0, Math.min(Math.round(it.col) || 0, n - span));
      Object.assign(it, { span, col });
      if (span === 1 || !place(out.slice(0, e.i + 1), n).errors.length) break;
    }
    if (from === 1) it.col = Math.max(0, Math.min(Math.round(it.col) || 0, n - 1)); // a bad column alone
    changed.add(e.i);
  }
  return { items: out, changed: [...changed].sort((a, b) => a - b) };
}

// A gap-free starting layout that keeps the given order: each photo goes where it sits highest;
// horizontals span two columns wherever the columns can be levelled, otherwise one.
export function auto(aspects: number[], n: Cols): Item[] {
  const items: Item[] = [];
  const g = GAP_RATIO[n];
  for (const aspect of aspects) {
    let best: { item: Item; top: number } | undefined;
    const spans = aspect >= WIDE ? [2, 1] : [1];
    for (const span of spans) {
      for (let col = 0; col + span <= n; col++) {
        const item = { aspect, col, span };
        const p = place([...items, item], n);
        if (p.errors.length) continue;
        const t = p.tiles[p.tiles.length - 1];
        const top = t.k + t.m * g;
        if (!best || top < best.top - EPS) best = { item, top };
      }
      if (best) break; // prefer the wider span whenever it fits
    }
    items.push(best!.item);
  }
  return items;
}

// ---- layout.yml entries -----------------------------------------------------------------------

export interface Entry {
  photo: string; // filename in the grid's folder, or a photos/-relative path for Featured
  col: number; // 1-based, as written in layout.yml
  span?: number;
}

export interface Resolved {
  items: (Item & { i: number })[]; // i: index into the grid's photos
  warnings: string[];
}

// Turn a grid's layout.yml entries into items. No entries at all: auto() in the default order.
// Entries that don't match a photo are skipped; photos not listed go at the end, one column wide,
// in the shortest column, so a newly added photo always shows up.
export function resolve(ids: string[], aspects: number[], entries: Entry[] | undefined, n: Cols): Resolved {
  if (!entries) return { items: auto(aspects, n).map((it, i) => ({ ...it, i })), warnings: [] };

  const index = new Map(ids.map((id, i) => [id.toLowerCase(), i]));
  const items: Resolved['items'] = [];
  const warnings: string[] = [];
  const used = new Set<number>();
  for (const e of entries) {
    const i = index.get(String(e?.photo ?? '').toLowerCase());
    if (i === undefined) {
      warnings.push(`"${e?.photo}" not found; skipped`);
      continue;
    }
    if (used.has(i)) {
      warnings.push(`"${e.photo}" is listed twice; the second is skipped`);
      continue;
    }
    used.add(i);
    let span = Number(e.span ?? 1);
    if (!Number.isInteger(span) || span < 1 || span > n) {
      warnings.push(`"${e.photo}": span ${e.span} must be 1-${n}; using ${Math.min(Math.max(1, Math.round(span) || 1), n)}`);
      span = Math.min(Math.max(1, Math.round(span) || 1), n);
    }
    let col = Number(e.col) - 1;
    if (!Number.isInteger(col) || col < 0 || col + span > n) {
      const fixed = Math.min(Math.max(0, Math.round(col) || 0), n - span);
      warnings.push(`"${e.photo}": column ${e.col} with span ${span} doesn't fit ${n} columns; using column ${fixed + 1}`);
      col = fixed;
    }
    items.push({ aspect: aspects[i], col, span, i });
  }
  const missing = ids.map((_, i) => i).filter((i) => !used.has(i));
  for (const i of missing) items.push({ aspect: aspects[i], col: shortest(items, n), span: 1, i });
  if (missing.length)
    warnings.push(`not arranged yet, added at the end: ${missing.map((i) => ids[i]).join(', ')}`);
  return { items, warnings };
}
