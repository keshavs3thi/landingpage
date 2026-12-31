// Studio's Metadata section: select one or many photos and set their film stock, camera, date, place,
// title, alt and so on. Edits are staged here and written in one Save (src/integrations/studio-meta.ts),
// as per-photo overrides in the folder's category.yml / project.yml. An empty field inherits: the
// placeholder says what from (folder yml, EXIF) and what the value is.

import { geoNaturalEarth1 } from 'd3-geo';

const FIELDS = ['medium', 'film', 'camera', 'lens', 'date', 'location', 'subject', 'title', 'alt'] as const;
type Field = (typeof FIELDS)[number];
type From = 'folder' | 'EXIF' | 'automatic';

interface MP {
  key: string;
  file: string;
  grid: string;
  hidden: boolean;
  color: string;
  aspect: number;
  url: string;
  own: Partial<Record<Field, string>>;
  inherit: Partial<Record<Field, { value: string; from: From }>>;
}
interface MetaData {
  grids: { key: string; title: string; category: string; project?: string }[];
  photos: MP[];
  places: Record<string, { lat: number; lng: number }>;
  suggest: Record<'film' | 'camera' | 'lens' | 'subject', string[]>;
}
interface Stage {
  set: Partial<Record<Field, string>>;
  unset: Set<Field>;
}
interface PlaceHit {
  kind: 'place' | 'city' | 'map';
  label: string;
  lat?: number;
  lng?: number;
  note: string;
}

const LABELS: Record<Field, string> = {
  medium: 'Medium',
  film: 'Film stock',
  camera: 'Camera',
  lens: 'Lens',
  date: 'Date',
  location: 'Place',
  subject: 'Subject',
  title: 'Title',
  alt: 'Alt text',
};
const FILTERS = {
  all: 'All',
  place: 'Missing place',
  alt: 'Missing alt',
  film: 'Film',
  digital: 'Digital',
} as const;
type Filter = keyof typeof FILTERS;
const MIXED = Symbol('mixed');
const DATE_RE = /^\d{4}(-\d{2}(-\d{2})?)?$/;
const STATE_KEY = 'studio-meta';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const thumb = (p: MP) => `/__studio/thumb?k=${encodeURIComponent(p.key)}`;

let app: HTMLElement;
let nav: () => string;
let active: () => boolean;
let data: MetaData | undefined;
let cur = '';
let filter: Filter = 'all';
let sel = new Set<string>();
let anchor: string | null = null;
let message = '';
let bad = false;
let busy = false;
const staged = new Map<string, Stage>();
const stagedPlaces: Record<string, { lat: number; lng: number }> = {};
let placeHits: PlaceHit[] = [];
let placeIndex = 0;
let picking: { label: string } | null = null; // the "pick on the map" overlay
let world: { width: number; height: number; land: string; scale: number; translate: [number, number] } | undefined;

// ---- lookups ------------------------------------------------------------------------------------

const byKey = () => new Map(data!.photos.map((p) => [p.key, p]));
const stage = (key: string) => {
  if (!staged.has(key)) staged.set(key, { set: {}, unset: new Set() });
  return staged.get(key)!;
};
// A photo's own (override) value, with staged edits applied.
function own(p: MP, f: Field): string | undefined {
  const s = staged.get(p.key);
  if (s?.unset.has(f)) return undefined;
  return s?.set[f] ?? p.own[f];
}
// What a photo inherits for a field. The build ignores EXIF for film photos (it's the scanner's), so
// once a photo is film here, EXIF values no longer count.
function inherited(p: MP, f: Field) {
  const i = p.inherit[f];
  return i?.from === 'EXIF' && f !== 'medium' && isFilm(p) ? undefined : i;
}
const value = (p: MP, f: Field) => own(p, f) ?? inherited(p, f)?.value;
const isFilm = (p: MP) => (own(p, 'medium') ?? p.inherit.medium?.value) === 'film';
const missingPlace = (p: MP) => !value(p, 'location');
const missingAlt = (p: MP) => !own(p, 'alt');
const dirty = (key: string) => {
  const s = staged.get(key);
  return !!s && (Object.keys(s.set).length > 0 || s.unset.size > 0);
};
export const metaDirty = () => [...staged.keys()].some(dirty) || Object.keys(stagedPlaces).length > 0;

const gridPhotos = (key = cur) => data!.photos.filter((p) => p.grid === key);
function visible() {
  return gridPhotos().filter((p) =>
    filter === 'place' ? missingPlace(p) && !p.hidden
    : filter === 'alt' ? missingAlt(p) && !p.hidden
    : filter === 'film' ? isFilm(p)
    : filter === 'digital' ? !isFilm(p)
    : true,
  );
}
const selected = () => data!.photos.filter((p) => sel.has(p.key));
const allPlaces = () => ({ ...data!.places, ...stagedPlaces });

// ---- staging ------------------------------------------------------------------------------------

function setField(photos: MP[], f: Field, v: string) {
  for (const p of photos) {
    const s = stage(p.key);
    s.unset.delete(f);
    if (v === p.own[f]) delete s.set[f];
    else s.set[f] = v;
    // A photo only counts as film through `medium` (load.ts), so naming a stock makes it film.
    if (f === 'film' && value(p, 'medium') !== 'film') setField([p], 'medium', 'film');
  }
}

function clearField(photos: MP[], f: Field) {
  for (const p of photos) {
    const s = stage(p.key);
    delete s.set[f];
    if (p.own[f] !== undefined) s.unset.add(f);
  }
}

function say(msg: string, isBad = false) {
  message = msg;
  bad = isBad;
}

// ---- rendering ----------------------------------------------------------------------------------

function navHtml() {
  const cats = [...new Set(data!.grids.map((g) => g.category))];
  const item = (key: string, label: string, cls = '') => {
    const photos = gridPhotos(key).filter((p) => !p.hidden);
    const missing = photos.filter(missingPlace).length;
    const changed = gridPhotos(key).some((p) => dirty(p.key));
    return `<button data-mgrid="${esc(key)}" class="${cls} ${key === cur ? 'on' : ''}">${esc(label)}<span class="navmeta">${
      changed ? '<i class="dot changed" title="unsaved changes"></i>' : ''
    }${missing ? `<span class="count" title="${missing} without a place">${missing}</span>` : ''}</span></button>`;
  };
  return `<nav class="grids">
    ${nav()}
    ${cats
      .map((c) => {
        const g = data!.grids.find((x) => x.key === c)!;
        return `<div class="cat">${item(c, g.title)}${data!.grids
          .filter((x) => x.category === c && x.project)
          .map((x) => item(x.key, x.title, 'sub'))
          .join('')}</div>`;
      })
      .join('')}
    <p class="legend"><span class="count">3</span> without a place <i class="dot changed"></i> unsaved</p>
  </nav>`;
}

function tilesHtml() {
  const list = visible();
  if (!list.length) return `<p class="empty">${gridPhotos().length ? 'Nothing matches this filter.' : 'No photos in this folder.'}</p>`;
  return `<div class="mtiles">${list
    .map((p) => {
      const cls = ['mtile', sel.has(p.key) && 'sel', p.hidden && 'hidden'].filter(Boolean).join(' ');
      const badges = [
        `<span class="b ${isFilm(p) ? 'film' : ''}" title="${isFilm(p) ? 'Film' : 'Digital'}">${isFilm(p) ? 'F' : 'D'}</span>`,
        !p.hidden && missingPlace(p) ? '<span class="b warn" title="No place">⌖</span>' : '',
        !p.hidden && missingAlt(p) ? '<span class="b warn" title="No alt text">alt</span>' : '',
        p.hidden ? '<span class="b" title="Hidden from the site">hidden</span>' : '',
      ].join('');
      return `<button class="${cls}" data-mkey="${esc(p.key)}" aria-pressed="${sel.has(p.key)}" title="${esc(p.file)}"
        style="background-color:${p.color};background-image:url('${thumb(p)}')">
        <span class="badges">${badges}</span>${dirty(p.key) ? '<i class="dot changed"></i>' : ''}
      </button>`;
    })
    .join('')}</div>`;
}

// The shared value of a field across the selection, or MIXED.
function common(photos: MP[], get: (p: MP) => string | undefined): string | undefined | typeof MIXED {
  const vals = new Set(photos.map(get));
  return vals.size > 1 ? MIXED : [...vals][0];
}

function placeholder(photos: MP[], f: Field) {
  const inh = common(photos, (p) => {
    const i = inherited(p, f);
    return i ? `${i.value} · ${i.from === 'automatic' ? 'automatic' : `from ${i.from}`}` : undefined;
  });
  if (inh === MIXED) return 'Inherited values differ';
  return inh ?? (f === 'location' ? 'Search a city or place…' : '—');
}

function fieldHtml(photos: MP[], f: Field) {
  const v = common(photos, (p) => own(p, f));
  const anyOwn = photos.some((p) => own(p, f) !== undefined);
  const clear = anyOwn
    ? `<button type="button" class="clear" data-clear="${f}" title="Remove the override; the inherited value applies">↺</button>`
    : '';
  const val = v === MIXED || v === undefined ? '' : v;
  const ph = v === MIXED ? 'Mixed' : placeholder(photos, f);
  const id = `mf-${f}`;

  if (f === 'medium') {
    // Lit by the value that applies (set here or inherited); the hint says which.
    const eff = common(photos, (p) => value(p, 'medium'));
    const btn = (m: string, label: string) =>
      `<button type="button" data-medium="${m}" aria-pressed="${eff === m}" class="${eff === m ? 'on' : ''}">${label}</button>`;
    const hint =
      eff === MIXED ? 'Mixed: some film, some digital'
      : !anyOwn ? `Inherited ${placeholder(photos, f).replace(/^[a-z]+ · /, '')}`
      : v === MIXED ? 'Set here for some photos'
      : 'Set here';
    return `<div class="mfield"><span class="mlabel">${LABELS[f]}</span><div class="seg">${btn('film', 'Film')}${btn('digital', 'Digital')}${clear}</div>
      <span class="mhint">${esc(hint)}</span></div>`;
  }
  if (f === 'location') {
    return `<div class="mfield place"><label class="mlabel" for="${id}">${LABELS[f]}</label><div class="row">
      <input id="${id}" data-field="location" data-place value="${esc(val)}" placeholder="${esc(ph)}" autocomplete="off" role="combobox" aria-expanded="${placeHits.length > 0}" aria-controls="place-hits">${clear}</div>
      <ul class="hits" id="place-hits" role="listbox" data-hits>${hitsHtml()}</ul></div>`;
  }
  const list = f === 'film' || f === 'camera' || f === 'lens' || f === 'subject' ? `list="ml-${f}"` : '';
  const input =
    f === 'alt'
      ? `<textarea id="${id}" data-field="alt" rows="3" placeholder="${esc(ph)}">${esc(val)}</textarea>`
      : `<input id="${id}" data-field="${f}" ${list} value="${esc(val)}" placeholder="${esc(ph)}" autocomplete="off"${
          f === 'date' ? ' inputmode="numeric" pattern="\\d{4}(-\\d{2}(-\\d{2})?)?"' : ''
        }>`;
  const hint =
    f === 'date' ? '<span class="mhint">YYYY, YYYY-MM or YYYY-MM-DD</span>'
    : f === 'alt' ? '<span class="mhint">Describe the photo for screen readers.</span>'
    : '';
  return `<div class="mfield"><label class="mlabel" for="${id}">${LABELS[f]}</label><div class="row">${input}${clear}</div>${hint}</div>`;
}

function hitsHtml() {
  return placeHits
    .map(
      (h, i) =>
        `<li role="option" id="hit-${i}" data-hit="${i}" class="${i === placeIndex ? 'on' : ''}" aria-selected="${i === placeIndex}">${esc(h.label)}<span>${esc(h.note)}</span></li>`,
    )
    .join('');
}

function panelHtml() {
  const photos = selected();
  if (!photos.length)
    return `<aside class="mpanel"><h2>Details</h2><p class="hint">Select photos to edit them. Shift-click selects a range, ⌘/Ctrl-click adds or removes one, A selects everything shown, Esc clears.</p>
      <p class="hint">Empty fields inherit from the folder’s yml or the camera’s EXIF; the grey text shows what and from where.</p></aside>`;
  const one = photos.length === 1 ? photos[0] : undefined;
  const film = photos.some(isFilm);
  return `<aside class="mpanel" aria-label="Details for ${photos.length} photo(s)">
    <h2>${one ? esc(one.file) : `${photos.length} photos`}</h2>
    <p class="hint" aria-live="polite">${
      one
        ? `<a href="${esc(one.url)}" target="_blank" rel="noopener">open page ↗</a>${one.hidden ? ' · hidden from the site' : ''}`
        : 'Changes apply to every selected photo.'
    }${film ? '<br>Film photos ignore EXIF (it’s the scanner’s). Every field is optional; a year is enough for the date.' : ''}</p>
    ${FIELDS.map((f) => fieldHtml(photos, f)).join('')}
  </aside>`;
}

function datalists() {
  return (['film', 'camera', 'lens', 'subject'] as const)
    .map((f) => {
      const vals = new Set([...data!.suggest[f], ...data!.photos.map((p) => own(p, f)).filter((v): v is string => !!v)]);
      return `<datalist id="ml-${f}">${[...vals].map((v) => `<option value="${esc(v)}">`).join('')}</datalist>`;
    })
    .join('');
}

function pickerHtml() {
  if (!picking) return '';
  const body = world
    ? `<svg viewBox="0 0 ${world.width} ${world.height}" data-world><path d="${world.land}" class="wland"/>${Object.values(allPlaces())
        .map((pl) => {
          const xy = projection()([pl.lng, pl.lat]);
          return xy ? `<circle cx="${xy[0]}" cy="${xy[1]}" r="3" class="wplace"/>` : '';
        })
        .join('')}</svg>`
    : '<p class="hint">Loading the map…</p>';
  return `<div class="picker" role="dialog" aria-modal="true" aria-label="Pick ${esc(picking.label)} on the map">
    <div class="pbox"><h2>Click where “${esc(picking.label)}” is</h2>${body}
    <p class="hint">City-level is plenty: the map draws soft glows, not pins. Esc cancels.</p>
    <button type="button" data-act="pick-cancel">Cancel</button></div></div>`;
}

const projection = () => geoNaturalEarth1().scale(world!.scale).translate(world!.translate);

export function renderMeta() {
  if (!data) {
    app.innerHTML = '<p class="loading">Loading metadata…</p>';
    return;
  }
  const focus = document.activeElement as HTMLElement | null;
  const focusField = focus?.dataset.field;
  const focusTile = focus?.dataset.mkey;
  const g = data.grids.find((x) => x.key === cur)!;
  const unsaved = data.photos.filter((p) => dirty(p.key)).length + Object.keys(stagedPlaces).length;
  const shown = visible();
  app.innerHTML = `
  <div class="shell meta">
    ${navHtml()}
    <main>
      <header>
        <h2>${esc(g.category === g.key ? g.title : `${data.grids.find((x) => x.key === g.category)!.title} › ${g.title}`)} <span class="folder">photos/${esc(g.key)}/</span></h2>
        <div class="tabs">${(Object.keys(FILTERS) as Filter[])
          .map((k) => `<button data-filter-m="${k}" class="${filter === k ? 'on' : ''}">${FILTERS[k]}</button>`)
          .join('')}</div>
        <div class="tools">
          <button data-act="select-all" ${shown.length ? '' : 'disabled'}>Select all (${shown.length})</button>
          <button data-act="revert" ${unsaved && !busy ? '' : 'disabled'}>Revert</button>
          <button data-act="save" class="primary" ${unsaved && !busy ? '' : 'disabled'}>Save${unsaved ? ` (${unsaved})` : ''}</button>
        </div>
      </header>
      <p class="msg ${bad ? 'bad' : ''}" aria-live="polite">${esc(message || `${sel.size ? `${sel.size} selected. ` : ''}Click photos to select them, then edit their details on the right. Nothing is written until you Save.`)}</p>
      ${tilesHtml()}
    </main>
    ${panelHtml()}
    ${datalists()}
  </div>
  ${pickerHtml()}`;
  if (focusField) {
    const el = app.querySelector<HTMLInputElement>(`[data-field="${focusField}"]`);
    el?.focus();
  } else if (focusTile) app.querySelector<HTMLElement>(`[data-mkey="${CSS.escape(focusTile)}"]`)?.focus();
}

// ---- place search ---------------------------------------------------------------------------------

let searchSeq = 0;
async function searchPlaces(q: string) {
  const query = q.trim();
  const fold = (s: string) => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const counts = new Map<string, number>();
  for (const p of data!.photos) {
    const v = value(p, 'location');
    if (v) counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  const known = Object.keys(allPlaces())
    .filter((n) => !query || fold(n).includes(fold(query)))
    .map((n) => ({ kind: 'place' as const, label: n, note: `${counts.get(n) ?? 0} photo(s)` }));
  const seq = ++searchSeq;
  let cities: PlaceHit[] = [];
  if (query.length >= 2) {
    const res: { label: string; lat: number; lng: number; population: number }[] = await (
      await fetch(`/__studio/api/cities?q=${encodeURIComponent(query)}`)
    ).json();
    if (seq !== searchSeq) return; // a newer keystroke won
    const knownSet = new Set(known.map((k) => k.label));
    cities = res
      .filter((c) => !knownSet.has(c.label))
      .map((c) => ({ kind: 'city', label: c.label, lat: c.lat, lng: c.lng, note: `pop. ${c.population.toLocaleString()}` }));
  }
  const exact = known.some((k) => fold(k.label) === fold(query)) || cities.some((c) => fold(c.label) === fold(query));
  placeHits = [
    ...known.slice(0, 6),
    ...cities,
    ...(query && !exact ? [{ kind: 'map' as const, label: query, note: 'pick on the map…' }] : []),
  ];
  placeIndex = 0;
  const ul = app.querySelector('[data-hits]');
  if (ul) ul.innerHTML = hitsHtml();
  app.querySelector('[data-place]')?.setAttribute('aria-expanded', String(placeHits.length > 0));
}

async function choose(h: PlaceHit) {
  placeHits = [];
  if (h.kind === 'map') {
    picking = { label: h.label };
    renderMeta();
    if (!world) {
      world = await (await fetch('/__studio/api/world')).json();
      renderMeta();
    }
    return;
  }
  if (h.kind === 'city' && h.lat !== undefined && h.lng !== undefined && !allPlaces()[h.label])
    stagedPlaces[h.label] = { lat: h.lat, lng: h.lng };
  setField(selected(), 'location', h.label);
  say(`Place set to ${h.label}${stagedPlaces[h.label] ? ' (new place, added to the map on Save)' : ''}.`);
  renderMeta();
}

// ---- events -------------------------------------------------------------------------------------

function clickTile(key: string, e: MouseEvent) {
  const list = visible().map((p) => p.key);
  if (e.shiftKey && anchor && list.includes(anchor)) {
    const [a, b] = [list.indexOf(anchor), list.indexOf(key)].sort((x, y) => x - y);
    if (!(e.metaKey || e.ctrlKey)) sel.clear();
    for (const k of list.slice(a, b + 1)) sel.add(k);
  } else if (e.metaKey || e.ctrlKey) {
    if (sel.has(key)) sel.delete(key);
    else sel.add(key);
    anchor = key;
  } else {
    sel = new Set([key]);
    anchor = key;
  }
  placeHits = [];
  say('');
}

async function save() {
  // Commit whatever field is being typed in first.
  (document.activeElement as HTMLElement | null)?.blur?.();
  const changes = [...staged.entries()]
    .filter(([k]) => dirty(k))
    .map(([key, s]) => ({ key, set: s.set, unset: [...s.unset] }));
  busy = true;
  say('Saving… (the gallery re-reads every photo, so this takes a few seconds)');
  renderMeta();
  try {
    const res = await fetch('/__studio/api/meta', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ changes, places: stagedPlaces }),
    });
    const out = await res.json();
    if (!res.ok) {
      say(out.problems?.join(' ') ?? 'Save failed.', true);
    } else {
      staged.clear();
      for (const k of Object.keys(stagedPlaces)) delete stagedPlaces[k];
      await load();
      say(`Saved to ${out.written.map((w: string) => `photos/${w}`).join(', ')}. Open gallery tabs reload on their own.`);
    }
  } catch (e) {
    say(`Save failed: ${(e as Error).message}`, true);
  }
  busy = false;
  renderMeta();
}

function persist() {
  try {
    sessionStorage.setItem(STATE_KEY, JSON.stringify({ cur, filter }));
  } catch {}
}

async function load() {
  data = await (await fetch('/__studio/api/meta')).json();
  if (!data!.grids.some((g) => g.key === cur)) cur = data!.grids[0]?.key ?? '';
  const keys = new Set(data!.photos.map((p) => p.key));
  sel = new Set([...sel].filter((k) => keys.has(k)));
}

// After photos are filed in or renamed elsewhere in Studio: read everything again on the next show.
export function resetMeta() {
  data = undefined;
}

export async function showMeta() {
  if (!data) {
    renderMeta();
    await load();
  }
  renderMeta();
}

export function initMeta(opts: { app: HTMLElement; nav: () => string; active: () => boolean }) {
  ({ app, nav, active } = opts);
  try {
    const s = JSON.parse(sessionStorage.getItem(STATE_KEY) ?? '{}');
    if (typeof s.cur === 'string') cur = s.cur;
    if (s.filter in FILTERS) filter = s.filter;
  } catch {}

  app.addEventListener('click', (e) => {
    if (!active() || !data || busy) return;
    const t = e.target as HTMLElement;
    const tile = t.closest<HTMLElement>('[data-mkey]');
    const b = t.closest<HTMLElement>('button');
    const hit = t.closest<HTMLElement>('[data-hit]');
    const hadHits = placeHits.length > 0;
    if (!t.closest('.place')) placeHits = []; // a click anywhere else closes the place results
    if (picking) {
      const svg = t.closest<SVGSVGElement>('svg[data-world]');
      if (svg && world) {
        const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM()!.inverse());
        const ll = projection().invert!([pt.x, pt.y]);
        if (ll && Number.isFinite(ll[0])) {
          stagedPlaces[picking.label] = { lat: Math.round(ll[1] * 100) / 100, lng: Math.round(ll[0] * 100) / 100 };
          setField(selected(), 'location', picking.label);
          say(`Place set to ${picking.label} (new place, added to the map on Save).`);
          picking = null;
        }
      } else if (b?.dataset.act === 'pick-cancel' || t.classList.contains('picker')) picking = null;
      else return;
      return renderMeta();
    }
    if (hit) return void choose(placeHits[Number(hit.dataset.hit)]);
    if (tile) clickTile(tile.dataset.mkey!, e);
    else if (b?.dataset.mgrid) {
      cur = b.dataset.mgrid;
      sel.clear();
      anchor = null;
      say('');
      persist();
    } else if (b?.dataset.filterM) {
      filter = b.dataset.filterM as Filter;
      persist();
    } else if (b?.dataset.medium) setField(selected(), 'medium', b.dataset.medium);
    else if (b?.dataset.clear) clearField(selected(), b.dataset.clear as Field);
    else if (b?.dataset.act === 'select-all') {
      sel = new Set(visible().map((p) => p.key));
      say('');
    } else if (b?.dataset.act === 'revert') {
      staged.clear();
      for (const k of Object.keys(stagedPlaces)) delete stagedPlaces[k];
      say('Reverted unsaved changes.');
    } else if (b?.dataset.act === 'save') return void save();
    else {
      if (hadHits && !placeHits.length) renderMeta();
      return;
    }
    renderMeta();
  });

  // Fields commit on change (blur or Enter), so typing never re-renders under the cursor.
  app.addEventListener('change', (e) => {
    if (!active() || !data) return;
    const t = e.target as HTMLInputElement;
    const f = t.dataset.field as Field | undefined;
    if (!f || f === 'location') return; // the place box commits through its results
    const v = t.value.trim();
    if (!v) return; // empty means "leave as is"; Clear (↺) removes an override
    if (f === 'date' && !DATE_RE.test(v)) {
      t.setAttribute('aria-invalid', 'true');
      say(`“${v}” isn’t a date: use YYYY, YYYY-MM or YYYY-MM-DD.`, true);
      app.querySelector('.msg')!.textContent = message;
      app.querySelector('.msg')!.classList.add('bad');
      return;
    }
    setField(selected(), f, v);
    say('');
    renderMeta();
  });

  app.addEventListener('input', (e) => {
    if (!active() || !data) return;
    const t = e.target as HTMLInputElement;
    if (t.matches('[data-place]')) void searchPlaces(t.value);
  });

  app.addEventListener('focusin', (e) => {
    if (!active() || !data) return;
    const t = e.target as HTMLInputElement;
    if (t.matches('[data-place]') && !placeHits.length) void searchPlaces(t.value);
  });

  app.addEventListener('keydown', (e) => {
    if (!active() || !data) return;
    const t = e.target as HTMLElement;
    if (t.matches('[data-place]') && placeHits.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        placeIndex = (placeIndex + (e.key === 'ArrowDown' ? 1 : -1) + placeHits.length) % placeHits.length;
        app.querySelector('[data-hits]')!.innerHTML = hitsHtml();
        t.setAttribute('aria-activedescendant', `hit-${placeIndex}`);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        void choose(placeHits[placeIndex]);
      } else if (e.key === 'Escape') {
        e.stopPropagation();
        placeHits = [];
        app.querySelector('[data-hits]')!.innerHTML = '';
      }
    } else if (t.matches('input:not([data-place])') && e.key === 'Enter') t.blur();
  });

  addEventListener('keydown', (e) => {
    if (!active() || !data) return;
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      if (metaDirty() && !busy) void save();
      return;
    }
    if ((e.target as HTMLElement).closest('input, textarea, select')) return;
    if (e.key === 'Escape') {
      if (picking) picking = null;
      else {
        sel.clear();
        say('');
      }
    } else if (e.key.toLowerCase() === 'a' && !e.metaKey && !e.ctrlKey && !e.altKey) {
      sel = new Set(visible().map((p) => p.key));
      say('');
    } else return;
    e.preventDefault();
    renderMeta();
  });
}
