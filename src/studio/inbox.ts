// Studio's Inbox section: new photos waiting in ../photos-incoming/ (outside the repo). Select some,
// then file them into People, Places, Cars or one of their subcategories; they move into photos/
// (web-sized, originals to ../photo-originals/) and show up in Layout and Metadata.
// Server side: src/integrations/studio-inbox.ts.

interface IP {
  file: string;
  aspect: number;
}
interface InboxData {
  folder: string;
  exists: boolean;
  photos: IP[];
  grids: { key: string; title: string }[];
}

const CATS = [
  { key: 'people', title: 'People', hotkey: '1' },
  { key: 'places', title: 'Places', hotkey: '2' },
  { key: 'cars', title: 'Cars', hotkey: '3' },
];

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const thumb = (f: string) => `/__studio/inbox-thumb?f=${encodeURIComponent(f)}`;

let app: HTMLElement;
let nav: () => string;
let active: () => boolean;
let changed: () => void;
let blocked: () => string;
let data: InboxData | undefined;
let sel = new Set<string>();
let message = '';
let bad = false;
let busy = false;

const say = (m: string, isBad = false) => ((message = m), (bad = isBad));

async function load() {
  data = await (await fetch('/__studio/api/inbox')).json();
  const files = new Set(data!.photos.map((p) => p.file));
  sel = new Set([...sel].filter((f) => files.has(f)));
}

export function renderInbox() {
  if (!data) {
    app.innerHTML = '<p class="loading">Loading the inbox…</p>';
    return;
  }
  const n = data.photos.length;
  const subs = data.grids.filter((g) => g.key.includes('/'));
  const none = !sel.size || busy;
  const hint = !data.exists
    ? `No ${data.folder} folder yet. Make it and drop new photos in it.`
    : !n
      ? 'Nothing waiting. Drop new photos in photos-incoming (next to the repo) and they appear here.'
      : `${sel.size ? `${sel.size} selected. ` : ''}Click photos to select them (1/2/3 file the selection into People/Places/Cars). Filed photos move into photos/, keep their name until Filenames renames them, and show up in Layout and Metadata.`;
  app.innerHTML = `
  <div class="shell">
    <nav class="grids">${nav()}
      <p class="legend">Waiting in<br><span class="folder">${esc(data.folder)}</span></p>
    </nav>
    <main>
      <header>
        <h2>Inbox <span class="folder">${n} waiting</span></h2>
        <div class="tools">
          <button data-inbox="all" ${n && !busy ? '' : 'disabled'}>Select all (${n})</button>
          <button data-inbox="none" ${sel.size && !busy ? '' : 'disabled'}>Clear</button>
        </div>
      </header>
      <div class="ifile">
        <span>File ${sel.size || ''} into</span>
        ${CATS.map((c) => `<button class="primary" data-file="${c.key}" ${none ? 'disabled' : ''} title="Key ${c.hotkey}">${c.title}</button>`).join('')}
        ${
          subs.length
            ? `<select data-file-sub ${none ? 'disabled' : ''} aria-label="File into a subcategory"><option value="">or a subcategory…</option>${subs
                .map((g) => `<option value="${esc(g.key)}">${esc(g.title)}</option>`)
                .join('')}</select>`
            : ''
        }
      </div>
      <p class="msg ${bad ? 'bad' : ''}" aria-live="polite">${esc(message || hint)}</p>
      <div class="itiles">${data.photos
        .map(
          (p) => `<button class="itile ${sel.has(p.file) ? 'sel' : ''}" data-ifile="${esc(p.file)}" aria-pressed="${sel.has(p.file)}" title="${esc(p.file)}">
            <img src="${thumb(p.file)}" alt="" loading="lazy" style="aspect-ratio:${p.aspect.toFixed(4)}">
            <span>${esc(p.file)}</span></button>`,
        )
        .join('')}</div>
    </main>
  </div>`;
}

async function file(grid: string) {
  if (!data || !sel.size || busy) return;
  const why = blocked();
  if (why) {
    say(why, true);
    return renderInbox();
  }
  const files = data.photos.map((p) => p.file).filter((f) => sel.has(f)); // in shown order
  const title = data.grids.find((g) => g.key === grid)?.title ?? grid;
  busy = true;
  let done = 0;
  const problems: string[] = [];
  for (const f of files) {
    say(`Filing ${done + 1} of ${files.length} into ${title}… (large photos are resized, a few seconds each)`);
    renderInbox();
    try {
      const res = await fetch('/__studio/api/inbox', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ file: f, grid }),
      });
      const out = await res.json();
      if (res.ok) done++;
      else problems.push(...(out.problems ?? [`${f}: failed`]));
    } catch (e) {
      problems.push(`${f}: ${(e as Error).message}`);
    }
  }
  if (done) changed();
  await load();
  busy = false;
  if (problems.length) say(`${done ? `Filed ${done} into ${title}. ` : ''}${problems.join(' ')}`, true);
  else say(`Filed ${done} photo${done === 1 ? '' : 's'} into ${title} (photos/${grid}/). Add their details in Metadata, then rename them in Filenames.`);
  renderInbox();
}

export async function showInbox() {
  if (!data) renderInbox();
  await load();
  renderInbox();
}

export function initInbox(opts: {
  app: HTMLElement;
  nav: () => string;
  active: () => boolean;
  blocked: () => string; // why filing must wait (unsaved layout work), or ''
  changed: () => void;
}) {
  ({ app, nav, active, blocked, changed } = opts);

  app.addEventListener('click', (e) => {
    if (!active() || !data || busy) return;
    const t = e.target as HTMLElement;
    const tile = t.closest<HTMLElement>('[data-ifile]');
    const b = t.closest<HTMLElement>('button');
    if (tile) {
      const f = tile.dataset.ifile!;
      if (sel.has(f)) sel.delete(f);
      else sel.add(f);
      say('');
    } else if (b?.dataset.file) return void file(b.dataset.file);
    else if (b?.dataset.inbox === 'all') sel = new Set(data.photos.map((p) => p.file));
    else if (b?.dataset.inbox === 'none') sel.clear();
    else return;
    renderInbox();
  });

  app.addEventListener('change', (e) => {
    if (!active()) return;
    const s = (e.target as HTMLElement).closest<HTMLSelectElement>('[data-file-sub]');
    if (s?.value) void file(s.value);
  });

  addEventListener('keydown', (e) => {
    if (!active() || busy || (e.target as HTMLElement).closest('input, select, textarea')) return;
    const c = CATS.find((c) => c.hotkey === e.key);
    if (c && sel.size) void file(c.key);
    else if (e.key === 'Escape' && sel.size) {
      sel.clear();
      renderInbox();
    }
  });
}
