// Studio's Filenames section: previews every photo's name under the naming convention (format.ts)
// from its current metadata, and renames them all in one go. Server side: studio-names.ts, which keeps
// the ymls, layout.yml, selected.yml and the originals in step.

interface Rename {
  key: string;
  dir: string;
  from: string;
  to: string;
  url: string;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

let app: HTMLElement;
let nav: () => string;
let active: () => boolean;
let blocked: () => string;
let changed: () => void;
let data: { total: number; renames: Rename[]; missingYear: string[] } | undefined;
let message = '';
let bad = false;
let busy = false;
let confirming = false;

const say = (m: string, isBad = false) => ((message = m), (bad = isBad));

async function load() {
  data = await (await fetch('/__studio/api/names')).json();
}

export function renderNames() {
  if (!data) {
    app.innerHTML = '<p class="loading">Working out filenames…</p>';
    return;
  }
  const n = data.renames.length;
  const missing = data.missingYear;
  const why =
    blocked() ||
    (missing.length
      ? `${missing.length} photo${missing.length === 1 ? ' has' : 's have'} no year yet (below). Set a date in Metadata, then Refresh; renaming waits until every photo has one.`
      : '');
  const dirs = [...new Set(data.renames.map((r) => r.dir))];
  const hint = why
    ? why
    : n
      ? `${n} of ${data.total} photos would get a new name. Their URLs change to the ones shown; everything that refers to them (ymls, layout, Featured, hidden, originals) is updated too.`
      : `All ${data.total} photos already follow the convention.`;
  app.innerHTML = `
  <div class="shell">
    <nav class="grids">${nav()}</nav>
    <main class="names">
      <header>
        <h2>Filenames <span class="folder">${n} to rename</span></h2>
        <div class="tools">
          <button data-names="refresh" ${busy ? 'disabled' : ''}>Refresh</button>
          <button data-names="apply" class="${confirming ? 'danger' : 'primary'}" ${n && !why && !busy ? '' : 'disabled'}>${
            confirming ? `Click again to rename ${n}` : `Rename ${n} file${n === 1 ? '' : 's'}`
          }</button>
        </div>
      </header>
      <p class="convention"><code>medium-year-NN.jpg</code>, e.g. <code>film-2023-01.jpg</code><br>
        Numbers count from 01 per category, medium and year, in grid order. Photos that already have such a name keep their number; new ones take the next free one. The URL is the filename without .jpg unless you set a custom one in URLs. Medium and year come from Metadata.</p>
      <p class="msg ${bad || why ? 'bad' : ''}" aria-live="polite">${esc(message || hint)}</p>
      ${
        missing.length
          ? `<h3 class="folder">No year yet</h3><table class="ntable">${missing
              .map((k) => `<tr><td><img src="/__studio/thumb?k=${encodeURIComponent(k)}" alt="" loading="lazy"></td><td class="old">photos/${esc(k)}</td></tr>`)
              .join('')}</table>`
          : ''
      }
      ${dirs
        .map(
          (d) => `<h3 class="folder">photos/${esc(d)}/</h3>
          <table class="ntable">${data!.renames
            .filter((r) => r.dir === d)
            .map(
              (r) => `<tr><td><img src="/__studio/thumb?k=${encodeURIComponent(r.key)}" alt="" loading="lazy"></td>
                <td class="old">${esc(r.from)}</td><td aria-hidden="true">→</td><td class="new">${esc(r.to)}<br><span class="folder">${esc(r.url)}</span></td></tr>`,
            )
            .join('')}</table>`,
        )
        .join('')}
    </main>
  </div>`;
}

async function apply() {
  busy = true;
  confirming = false;
  say('Renaming…');
  renderNames();
  try {
    const res = await fetch('/__studio/api/names', { method: 'POST' });
    const out = await res.json();
    if (!res.ok) say(out.problems?.join(' ') ?? 'Renaming failed.', true);
    else {
      changed();
      say(`Renamed ${out.renamed} photo${out.renamed === 1 ? '' : 's'}${out.originals ? ` and ${out.originals} original${out.originals === 1 ? '' : 's'}` : ''}. Open gallery tabs reload on their own.`);
    }
  } catch (e) {
    say(`Renaming failed: ${(e as Error).message}`, true);
  }
  await load();
  busy = false;
  renderNames();
}

export async function showNames() {
  confirming = false;
  renderNames();
  await load();
  renderNames();
}

export function initNames(opts: {
  app: HTMLElement;
  nav: () => string;
  active: () => boolean;
  blocked: () => string; // why renaming must wait (unsaved work elsewhere), or ''
  changed: () => void;
}) {
  ({ app, nav, active, blocked, changed } = opts);
  app.addEventListener('click', (e) => {
    if (!active() || !data || busy) return;
    const b = (e.target as HTMLElement).closest<HTMLElement>('button');
    if (b?.dataset.names === 'apply') {
      if (!confirming) {
        confirming = true;
        say('This renames the files on disk and changes their URLs. Click again to go ahead.');
        return renderNames();
      }
      return void apply();
    }
    confirming = false;
    if (b?.dataset.names === 'refresh') {
      say('');
      return void showNames();
    }
  });
}
