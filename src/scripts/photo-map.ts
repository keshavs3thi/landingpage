// Places: the Grid / Map toggle and the map's hotspots. The inline script in Gallery.astro has
// already picked the first view (#map / #grid, the visitor's last choice, else SITE.placesDefaultView)
// and written it to <html data-ph-view>; CSS shows the matching view. This module keeps the toggle,
// URL hash and memory in step, opens a hotspot's thumbnail strip, and hands thumbnails to the viewer.

import { initPlasma, readMapData } from './about-plasma';

type View = 'grid' | 'map';

const KEY = 'ph-places-view';
const FADE_MS = 150;
const root = document.documentElement;
const toggle = document.querySelector<HTMLElement>('[data-view-toggle]');
const mapEl = document.querySelector<HTMLElement>('[data-places-map]');
const reduce = matchMedia('(prefers-reduced-motion: reduce)');

if (toggle) initToggle(toggle);
if (mapEl) {
  initMap(mapEl);
  if (mapEl.dataset.heat) initPlasma(mapEl, readMapData(mapEl)); // colour heat, as on the About map
}

function initToggle(toggle: HTMLElement) {
  const buttons = Array.from(toggle.querySelectorAll<HTMLButtonElement>('[data-view-btn]'));
  const panes = Object.fromEntries(
    (['grid', 'map'] as View[]).map((v) => [v, document.querySelector<HTMLElement>(`[data-view="${v}"]`)]),
  ) as Record<View, HTMLElement | null>;

  const current = (): View => (root.dataset.phView === 'map' ? 'map' : 'grid');

  function sync() {
    for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.viewBtn === current()));
  }

  function set(v: View, { animate = true, remember = true } = {}) {
    if (v === current()) return;
    root.dataset.phView = v;
    sync();
    // Replace rather than push: the viewer owns history entries on this page, and Back should leave it.
    history.replaceState(history.state, '', `${location.pathname}${location.search}#${v}`);
    if (remember) {
      try {
        localStorage.setItem(KEY, v);
      } catch {}
    }
    const pane = panes[v];
    if (animate && pane && !reduce.matches)
      pane.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FADE_MS, easing: 'ease-out' });
  }

  for (const b of buttons) b.addEventListener('click', () => set(b.dataset.viewBtn as View));

  addEventListener('hashchange', () => {
    const h = location.hash.slice(1);
    if (h === 'map' || h === 'grid') set(h, { remember: false });
  });

  sync();
}

function initMap(map: HTMLElement) {
  const spots = Array.from(map.querySelectorAll<HTMLButtonElement>('[data-spot]'));
  const strips = new Map(
    Array.from(map.querySelectorAll<HTMLElement>('[data-strip]')).map((s) => [s.dataset.strip!, s]),
  );
  const heats = new Map(
    Array.from(map.querySelectorAll<SVGElement>('[data-glow]')).map((h) => [h.dataset.glow!, h]),
  );
  let openId: string | null = null;

  function close({ focus = false } = {}) {
    if (!openId) return;
    const id = openId;
    openId = null;
    strips.get(id)!.hidden = true;
    heats.get(id)?.classList.remove('is-active');
    const spot = spots.find((s) => s.dataset.spot === id);
    spot?.setAttribute('aria-expanded', 'false');
    map.classList.remove('has-active');
    if (focus) spot?.focus();
  }

  function open(id: string, { focus = false } = {}) {
    if (openId === id) return close();
    close();
    openId = id;
    const strip = strips.get(id)!;
    strip.hidden = false;
    heats.get(id)?.classList.add('is-active');
    spots.find((s) => s.dataset.spot === id)?.setAttribute('aria-expanded', 'true');
    map.classList.add('has-active');
    if (!reduce.matches)
      strip.animate([{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }], {
        duration: FADE_MS,
        easing: 'ease-out',
      });
    // Keyboard users go straight to the photos; pointer users keep their place on the map.
    if (focus) strip.querySelector<HTMLElement>('a')?.focus({ preventScroll: true });
    if (strip.getBoundingClientRect().bottom > innerHeight)
      strip.scrollIntoView({ block: 'nearest', behavior: reduce.matches ? 'auto' : 'smooth' });
  }

  for (const s of spots) {
    // detail === 0: activated from the keyboard (Enter/Space), not a pointer.
    s.addEventListener('click', (e) => open(s.dataset.spot!, { focus: e.detail === 0 }));
    s.addEventListener('pointerenter', () => heats.get(s.dataset.spot!)?.classList.add('is-hover'));
    s.addEventListener('pointerleave', () => heats.get(s.dataset.spot!)?.classList.remove('is-hover'));
    s.addEventListener('focus', () => heats.get(s.dataset.spot!)?.classList.add('is-hover'));
    s.addEventListener('blur', () => heats.get(s.dataset.spot!)?.classList.remove('is-hover'));
  }

  map.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && openId) {
      e.preventDefault();
      close({ focus: true });
    }
  });

  // Tapping or clicking empty map closes the strip.
  map.querySelector('.map-stage')?.addEventListener('click', (e) => {
    if (!(e.target as Element).closest('[data-spot]')) close();
  });

  // Thumbnails link to the photo's URL; with JS, open it in the viewer in place.
  map.addEventListener('click', (e) => {
    const a = (e.target as Element).closest<HTMLAnchorElement>('a[data-open-index]');
    if (!a || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (!document.querySelector('[data-viewer]')) return;
    e.preventDefault();
    document.dispatchEvent(
      new CustomEvent('photo:open', { detail: { index: Number(a.dataset.openIndex), from: a } }),
    );
  });
}
