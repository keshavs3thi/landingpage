// Phone explorer for the About map: a full-screen <dialog> opened from the ticker. Pinch to zoom, drag
// to pan, double-tap to zoom in. Aim assist: a tap selects the nearest place within AIM_PX of the
// finger, and while the finger is down a lock-on ring shows which place that will be. A card at the
// bottom shows the selected place; ‹ › step through every place. ✕, the phone's Back and Esc all close
// it (opening pushes a history entry, so Back returns to the About page rather than leaving it).
// Subtle hints explain the gestures once; each is remembered after it's been used (localStorage).

import { createHeatLayer, type MapData } from './about-plasma';

const MAX_ZOOM = 6; // relative to the whole map fitting the screen
const OPEN_ZOOM = 2.5; // and never shorter than the screen, so a phone opens on big, tappable dots
const FOCUS_ZOOM = 2.2; // at least this zoomed in when gliding to a place
const AIM_PX = 64; // aim assist: how far from a place a tap still counts
const TAP_PX = 8; // more movement than this is a drag, not a tap
const TAP_MS = 300;
const GLIDE_MS = 300;
const HINT_MS = 3500;

const seen = (name: string) => {
  try {
    return localStorage.getItem(`am-hint-${name}`) === '1';
  } catch {
    return false;
  }
};
const markSeen = (name: string) => {
  try {
    localStorage.setItem(`am-hint-${name}`, '1');
  } catch {}
};

export interface Explorer {
  open(mx: number, my: number): void; // map coordinates to centre on
}

export function initExplorer(root: HTMLElement, data: MapData, mono: boolean): Explorer | undefined {
  const dialog = root.querySelector<HTMLDialogElement>('[data-explorer]');
  const canvas = dialog?.querySelector<HTMLCanvasElement>('[data-ex-canvas]');
  const land = root.querySelector('.am-land')?.getAttribute('d');
  const visited = root.querySelector('.am-visited')?.getAttribute('d');
  if (!dialog || !canvas || land == null || visited == null) return;
  const $ = <T extends Element>(sel: string) => dialog.querySelector<T>(sel)!;
  const ring = $<HTMLElement>('[data-ring]');
  const body = $<HTMLElement>('[data-card-body]');
  const count = $<HTMLElement>('[data-count]');
  const exploreHint = $<HTMLElement>('[data-hint="explore"]');
  const navHint = $<HTMLElement>('[data-hint="nav"]');
  const card = $<HTMLElement>('[data-card]');
  const cards = Array.from(dialog.querySelectorAll<HTMLTemplateElement>('template[data-card-for]'));
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const n = data.cores.length;

  let selected = -1;
  let fit = 1; // scale at which the whole map fits the screen
  const layer = createHeatLayer(canvas, data, {
    grey: { land, visited },
    mono,
    boosted: (k) => k === selected,
    onResize: (l) => {
      fit = Math.min(l.width / data.W, l.height / data.H);
      setView(l.view.s || fit * OPEN_ZOOM, l.view.tx, l.view.ty, false);
    },
  });

  // ---- view ---------------------------------------------------------------------------------------

  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  // Keep the map on screen: centred when smaller than the screen, edges never past it when larger.
  function setView(s: number, tx: number, ty: number, draw = true) {
    s = clamp(s, fit, fit * MAX_ZOOM);
    const mw = data.W * s;
    const mh = data.H * s;
    const { width: w, height: h } = layer;
    tx = mw <= w ? (w - mw) / 2 : clamp(tx, w - mw, 0);
    ty = mh <= h ? (h - mh) / 2 : clamp(ty, h - mh, 0);
    layer.view = { s, tx, ty };
    placeRing();
    if (draw) layer.redraw();
  }

  let glide = 0;
  function animateTo(s: number, tx: number, ty: number) {
    cancelAnimationFrame(glide);
    const from = { ...layer.view };
    if (reduce.matches) return setView(s, tx, ty);
    const t0 = performance.now();
    const step = (now: number) => {
      const p = Math.min(1, (now - t0) / GLIDE_MS);
      const e = 1 - (1 - p) ** 3; // ease-out cubic
      setView(from.s + (s - from.s) * e, from.tx + (tx - from.tx) * e, from.ty + (ty - from.ty) * e);
      if (p < 1) glide = requestAnimationFrame(step);
    };
    glide = requestAnimationFrame(step);
  }

  const toScreen = (x: number, y: number) => [x * layer.view.s + layer.view.tx, y * layer.view.s + layer.view.ty];
  const cardTop = () => card.getBoundingClientRect().top - dialog.getBoundingClientRect().top;

  // Centre a place in the space above the card, zooming in if needed.
  function glideTo(k: number) {
    const [x, y] = data.cores[k];
    const s = Math.max(layer.view.s, fit * FOCUS_ZOOM);
    animateTo(s, layer.width / 2 - x * s, cardTop() / 2 - y * s);
  }

  function zoomAt(px: number, py: number, factor: number) {
    const { s, tx, ty } = layer.view;
    const s2 = clamp(s * factor, fit, fit * MAX_ZOOM);
    animateTo(s2, px - ((px - tx) / s) * s2, py - ((py - ty) / s) * s2);
  }

  // ---- aim assist ---------------------------------------------------------------------------------

  // The place nearest a screen point, if it's within AIM_PX; else -1.
  function aim(px: number, py: number) {
    let best = -1;
    let bd = AIM_PX;
    data.cores.forEach(([x, y], k) => {
      const [sx, sy] = toScreen(x, y);
      const d = Math.hypot(sx - px, sy - py);
      if (d <= bd) [best, bd] = [k, d];
    });
    return best;
  }

  let candidate = -1; // the place a finger is currently locked on to
  function placeRing() {
    const k = candidate >= 0 ? candidate : selected;
    ring.classList.toggle('is-on', k >= 0);
    ring.classList.toggle('is-locking', candidate >= 0 && candidate !== selected);
    if (k < 0) return;
    const [x, y, r] = data.cores[k];
    const [sx, sy] = toScreen(x, y);
    ring.style.setProperty('--d', `${Math.max(30, r * layer.view.s * 2 + 16)}px`);
    ring.style.transform = `translate(${sx}px, ${sy}px)`;
  }
  function lockOn(k: number) {
    if (k === candidate) return;
    candidate = k;
    placeRing();
  }

  // ---- card -----------------------------------------------------------------------------------------

  function select(k: number, { fromNav = false } = {}) {
    if (k < 0) return;
    if (k !== selected) navigator.vibrate?.(8);
    selected = k;
    body.replaceChildren(cards[k].content.cloneNode(true));
    count.textContent = `${k + 1} / ${n}`;
    if (!fromNav && !seen('nav')) navHint.hidden = false;
    placeRing();
    layer.redraw();
    // A place hidden behind the card (or off screen) glides into view.
    const [sx, sy] = toScreen(data.cores[k][0], data.cores[k][1]);
    if (fromNav || sy > cardTop() - 24 || sy < 0 || sx < 0 || sx > layer.width) glideTo(k);
  }

  function step(dir: number) {
    dismiss(exploreHint, 'explore');
    navHint.hidden = true;
    markSeen('nav');
    select(selected < 0 ? (dir > 0 ? 0 : n - 1) : (selected + dir + n) % n, { fromNav: true });
  }
  $<HTMLButtonElement>('[data-prev]').addEventListener('click', () => step(-1));
  $<HTMLButtonElement>('[data-next]').addEventListener('click', () => step(1));
  dialog.querySelectorAll<HTMLButtonElement>('[data-goto]').forEach((b) =>
    b.addEventListener('click', () => select(Number(b.dataset.goto), { fromNav: true })),
  );

  // ---- hints ------------------------------------------------------------------------------------------

  let hintTimer = 0;
  function dismiss(el: HTMLElement, name: string) {
    if (!el.classList.contains('is-on')) return;
    el.classList.remove('is-on');
    clearTimeout(hintTimer);
    markSeen(name);
  }

  // ---- gestures ---------------------------------------------------------------------------------------

  const pointers = new Map<number, { x: number; y: number }>();
  let press: { x: number; y: number; t: number; tx: number; ty: number; moved: boolean } | null = null;
  let pinch: { d0: number; mx: number; my: number; s0: number } | null = null;
  let lastTap: { x: number; y: number; t: number } | null = null;

  const local = (e: PointerEvent | WheelEvent) => {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const pair = () => {
    const [a, b] = [...pointers.values()];
    return { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
  };

  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    cancelAnimationFrame(glide);
    const p = local(e);
    pointers.set(e.pointerId, p);
    if (pointers.size === 1) {
      press = { ...p, t: performance.now(), tx: layer.view.tx, ty: layer.view.ty, moved: false };
      lockOn(aim(p.x, p.y));
    } else if (pointers.size === 2) {
      press = null;
      lockOn(-1);
      const { d, mx, my } = pair();
      const { s, tx, ty } = layer.view;
      pinch = { d0: d, mx: (mx - tx) / s, my: (my - ty) / s, s0: s };
      dismiss(exploreHint, 'explore');
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;
    const p = local(e);
    pointers.set(e.pointerId, p);
    if (pinch && pointers.size >= 2) {
      const { d, mx, my } = pair();
      const s = clamp(pinch.s0 * (d / pinch.d0), fit, fit * MAX_ZOOM);
      setView(s, mx - pinch.mx * s, my - pinch.my * s);
    } else if (press) {
      const dx = p.x - press.x;
      const dy = p.y - press.y;
      if (!press.moved && Math.hypot(dx, dy) > TAP_PX) {
        press.moved = true;
        lockOn(-1);
        dismiss(exploreHint, 'explore');
      }
      if (press.moved) setView(layer.view.s, press.tx + dx, press.ty + dy);
      else lockOn(aim(p.x, p.y));
    }
  });

  function release(e: PointerEvent) {
    if (!pointers.delete(e.pointerId)) return;
    const p = local(e);
    if (pinch && pointers.size < 2) {
      pinch = null;
      // One finger still down after a pinch: let it pan from here, but never count it as a tap.
      const [rest] = [...pointers.values()];
      press = rest ? { ...rest, t: 0, tx: layer.view.tx, ty: layer.view.ty, moved: true } : null;
      return;
    }
    if (pointers.size > 0) return;
    const tapped = press && !press.moved && performance.now() - press.t < TAP_MS && e.type === 'pointerup';
    const k = candidate;
    press = null;
    lockOn(-1);
    if (!tapped) return;
    const now = performance.now();
    if (lastTap && now - lastTap.t < TAP_MS && Math.hypot(p.x - lastTap.x, p.y - lastTap.y) < 30) {
      lastTap = null;
      dismiss(exploreHint, 'explore');
      return zoomAt(p.x, p.y, 2); // double-tap: zoom in around the tap
    }
    lastTap = { ...p, t: now };
    if (k >= 0) {
      dismiss(exploreHint, 'explore');
      select(k);
    }
  }
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);

  // Trackpads and mice, for completeness: wheel or pinch-gesture zooms around the pointer.
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const p = local(e);
      const { s, tx, ty } = layer.view;
      const s2 = clamp(s * Math.exp(-e.deltaY * 0.002), fit, fit * MAX_ZOOM);
      setView(s2, p.x - ((p.x - tx) / s) * s2, p.y - ((p.y - ty) / s) * s2);
    },
    { passive: false },
  );

  // ---- open / close -----------------------------------------------------------------------------------

  let pushed = false;
  function open(mx: number, my: number) {
    if (dialog!.open) return;
    dialog!.showModal();
    history.pushState({ amExplorer: true }, '');
    pushed = true;
    // The canvas only has a size once the dialog is showing.
    requestAnimationFrame(() => {
      const r = canvas!.getBoundingClientRect();
      fit = Math.min(r.width / data.W, r.height / data.H);
      const s = Math.max(fit * OPEN_ZOOM, r.height / data.H);
      layer.view = { s, tx: 0, ty: 0 };
      layer.width = r.width;
      layer.height = r.height;
      setView(s, r.width / 2 - mx * s, r.height * 0.4 - my * s);
      // Opened by tapping near a place on the ticker: start on it.
      const [px, py] = toScreen(mx, my);
      const k = aim(px, py);
      if (k >= 0) select(k);
    });
    if (!seen('explore')) {
      exploreHint.classList.add('is-on');
      hintTimer = window.setTimeout(() => exploreHint.classList.remove('is-on'), HINT_MS);
    }
  }

  const closeNow = () => {
    if (dialog.open) dialog.close();
  };
  $<HTMLButtonElement>('[data-close]').addEventListener('click', () => (pushed ? history.back() : closeNow()));
  addEventListener('popstate', () => {
    pushed = false;
    closeNow();
  });
  dialog.addEventListener('cancel', (e) => {
    // Esc: go back through history too, so the entry pushed on open doesn't linger.
    e.preventDefault();
    if (pushed) history.back();
    else closeNow();
  });

  return { open };
}
