// Studio's URLs section: every photo's page URL, and a custom slug for any photo that should have a
// nicer one than its filename (/photo/cars/flamethrower/ instead of /photo/cars/film-2023-01/).
// Saved as `url:` in the folder's yml through the Metadata save (studio-meta.ts), which checks the
// slug is valid and not used by another photo in the same category. Empty = back to the filename.

interface UP {
  key: string;
  file: string;
  grid: string;
  hidden: boolean;
  url: string;
  own: { url?: string };
}

const CATS = [
  { key: 'people', title: 'People' },
  { key: 'places', title: 'Places' },
  { key: 'cars', title: 'Cars' },
];
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const defaultSlug = (file: string) =>
  file
    .replace(/\.[^.]+$/, '')
    .replace(/^\d+[-_ .]+(?=.)/, '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

let app: HTMLElement;
let nav: () => string;
let active: () => boolean;
let changed: () => void;
let photos: UP[] | undefined;
let cat = 'people';
let message = '';
let bad = false;
let busy = false;

const say = (m: string, isBad = false) => ((message = m), (bad = isBad));

async function load() {
  photos = (await (await fetch('/__studio/api/meta')).json()).photos;
}

export function renderUrls() {
  if (!photos) {
    app.innerHTML = '<p class="loading">Loading URLs…</p>';
    return;
  }
  const list = photos.filter((p) => p.grid.split('/')[0] === cat);
  const custom = list.filter((p) => p.own.url).length;
  app.innerHTML = `
  <div class="shell">
    <nav class="grids">${nav()}</nav>
    <main class="names">
      <header>
        <h2>URLs <span class="folder">${custom} custom in ${esc(CATS.find((c) => c.key === cat)!.title)}</span></h2>
        <div class="tabs">${CATS.map((c) => `<button data-ucat="${c.key}" class="${c.key === cat ? 'on' : ''}">${c.title}</button>`).join('')}</div>
      </header>
      <p class="msg ${bad ? 'bad' : ''}" aria-live="polite">${esc(
        message ||
          'Each photo’s page is /photo/<category>/<slug>/. The slug is the filename unless you type a custom one: lowercase letters, digits and dashes. Enter saves; empty goes back to the filename. Renaming in Filenames keeps custom URLs.',
      )}</p>
      <table class="ntable">${list
        .map(
          (p) => `<tr class="${p.hidden ? 'hiddenrow' : ''}"><td><img src="/__studio/thumb?k=${encodeURIComponent(p.key)}" alt="" loading="lazy"></td>
          <td class="old">${esc(p.key.slice(cat.length + 1))}${p.hidden ? ' <span class="folder">(hidden)</span>' : ''}</td>
          <td class="new"><form data-url="${esc(p.key)}" class="urlform"><span class="folder">/photo/${esc(cat)}/</span><input name="slug" value="${esc(p.own.url ?? '')}" placeholder="${esc(defaultSlug(p.file))}" aria-label="Custom URL for ${esc(p.file)}" spellcheck="false" ${busy ? 'disabled' : ''}><span class="folder">/</span>
          <button type="submit" ${busy ? 'disabled' : ''}>Save</button></form></td></tr>`,
        )
        .join('')}</table>
    </main>
  </div>`;
}

async function save(key: string, slug: string) {
  const p = photos?.find((x) => x.key === key);
  if (!p) return;
  const v = slug.trim().toLowerCase();
  if (v && !SLUG.test(v)) {
    say(`“${slug}”: use lowercase letters, digits and single dashes.`, true);
    return renderUrls();
  }
  if ((p.own.url ?? '') === v) return;
  busy = true;
  renderUrls();
  try {
    const res = await fetch('/__studio/api/meta', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ changes: [v ? { key, set: { url: v } } : { key, unset: ['url'] }] }),
    });
    const out = await res.json();
    if (!res.ok) say(out.problems?.join(' ') ?? 'Save failed.', true);
    else {
      changed();
      say(v ? `${p.file} is now at /photo/${cat}/${v}/.` : `${p.file} is back at its filename URL.`);
    }
  } catch (e) {
    say(`Save failed: ${(e as Error).message}`, true);
  }
  await load();
  busy = false;
  renderUrls();
}

export async function showUrls() {
  renderUrls();
  await load();
  renderUrls();
}

export function initUrls(opts: { app: HTMLElement; nav: () => string; active: () => boolean; changed: () => void }) {
  ({ app, nav, active, changed } = opts);
  app.addEventListener('click', (e) => {
    if (!active() || busy) return;
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-ucat]');
    if (!b) return;
    cat = b.dataset.ucat!;
    say('');
    renderUrls();
  });
  app.addEventListener('submit', (e) => {
    if (!active()) return;
    const form = (e.target as HTMLElement).closest<HTMLFormElement>('[data-url]');
    if (!form) return;
    e.preventDefault();
    void save(form.dataset.url!, String(new FormData(form).get('slug') ?? ''));
  });
}
