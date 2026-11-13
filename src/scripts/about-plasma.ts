// About map heatmap renderer, shared by the desktop map, the phone ticker and the phone explorer.
// The SVG underneath already draws every dot in grey (the no-JS look); a heat layer paints the lit
// dots again on a canvas in a standard cold-to-hot heatmap scale. Each dot's heat comes from the build
// (src/lib/about-map.ts): time spent at the nearest place, falling off with distance. Slow plasma
// waves (sum of sines) ripple each dot's brightness, never its colour, so it moves without changing
// what the colours mean. Static under reduced motion; paused when off-screen or the tab is hidden.

import { dotRadius } from '../data/about-map';

type Heat = [x: number, y: number, light: number, spot: number];
type Core = [x: number, y: number, r: number];

export interface MapData {
  W: number;
  H: number;
  heat: Heat[];
  cores: Core[];
}

export const readMapData = (el: HTMLElement): MapData => ({
  W: Number(el.dataset.w),
  H: Number(el.dataset.h),
  heat: JSON.parse(el.dataset.heat ?? '[]'),
  cores: JSON.parse(el.dataset.cores ?? '[]'),
});

// Heatmap scale, cold to hot: blue -> cyan -> green -> yellow -> red.
const STOPS: [number, [number, number, number]][] = [
  [0, [40, 70, 255]],
  [0.3, [0, 220, 255]],
  [0.5, [60, 255, 110]],
  [0.72, [255, 225, 0]],
  [1, [255, 45, 30]],
];
const CYCLE_S = 3; // seconds for the waves to drift through one cycle
const RIPPLE = 0.5; // how deep the brightness waves go: 0.5 = troughs at half brightness
const BLOOM = 1.4; // soft halo drawn around each dot, as a multiple of its radius
const GREY = { land: 'rgba(246,243,238,0.17)', visited: 'rgba(246,243,238,0.32)', width: 5.6 }; // as the SVG

const TAU = Math.PI * 2;

function colour(v: number): string {
  const x = Math.min(1, Math.max(0, v));
  let i = 0;
  while (i < STOPS.length - 2 && x > STOPS[i + 1][0]) i++;
  const [p0, a] = STOPS[i];
  const [p1, b] = STOPS[i + 1];
  const f = (x - p0) / (p1 - p0);
  return `${Math.round(a[0] + (b[0] - a[0]) * f)},${Math.round(a[1] + (b[1] - a[1]) * f)},${Math.round(a[2] + (b[2] - a[2]) * f)}`;
}

// Brightness waves: two plane waves (about 90 and 130 viewBox units long, so a couple cross each
// place's patch) travelling in different directions; where they meet they interfere like plasma. 0..1.
function wave(x: number, y: number, t: number): number {
  const v = 0.6 * Math.sin(x * 0.06 + y * 0.03 - t) + 0.4 * Math.sin(y * 0.045 - x * 0.02 + t * 0.7);
  return (v + 1) / 2;
}

export interface HeatLayer {
  // CSS pixels per map unit, and the map origin's offset in CSS pixels.
  view: { s: number; tx: number; ty: number };
  width: number; // canvas size in CSS pixels
  height: number;
  redraw(): void; // draw now if the animation isn't running (reduced motion, paused)
}

export interface LayerOptions {
  copies?: number; // draw the map this many times side by side (the ticker's seamless loop)
  grey?: { land: string; visited: string }; // also paint the grey matrix (SVG path data) underneath
  mono?: boolean; // heat in grey instead of colour (SITE.aboutMapPlasma off)
  boosted?: (spot: number) => boolean; // brighten this place's patch (hovered, open or selected)
  onResize?: (layer: HeatLayer) => void; // set `view` for the new size
}

export function createHeatLayer(canvas: HTMLCanvasElement, data: MapData, opts: LayerOptions = {}): HeatLayer {
  const ctx = canvas.getContext('2d')!;
  const { copies = 1, mono = false, boosted = () => false } = opts;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  let dpr = 1;

  // The grey matrix only changes with the view, so it's drawn into a cached bitmap.
  const greyPaths = opts.grey && { land: new Path2D(opts.grey.land), visited: new Path2D(opts.grey.visited) };
  let greyKey = '';
  const greyCanvas = greyPaths ? document.createElement('canvas') : undefined;

  const layer: HeatLayer = { view: { s: 1, tx: 0, ty: 0 }, width: 0, height: 0, redraw };

  function resize() {
    const r = canvas.getBoundingClientRect();
    if (!r.width || !r.height) return;
    dpr = Math.min(devicePixelRatio || 1, 2);
    layer.width = r.width;
    layer.height = r.height;
    canvas.width = Math.round(r.width * dpr);
    canvas.height = Math.round(r.height * dpr);
    opts.onResize?.(layer);
    redraw();
  }

  function paintGrey() {
    const { s, tx, ty } = layer.view;
    const key = `${canvas.width}x${canvas.height}:${s}:${tx}:${ty}`;
    if (key !== greyKey) {
      greyKey = key;
      greyCanvas!.width = canvas.width;
      greyCanvas!.height = canvas.height;
      const g = greyCanvas!.getContext('2d')!;
      g.setTransform(dpr * s, 0, 0, dpr * s, dpr * tx, dpr * ty);
      g.lineCap = 'round';
      g.lineWidth = GREY.width;
      g.strokeStyle = GREY.land;
      g.stroke(greyPaths!.land);
      g.strokeStyle = GREY.visited;
      g.stroke(greyPaths!.visited);
    }
    ctx.drawImage(greyCanvas!, 0, 0);
  }

  function draw(ms: number) {
    const t = (ms / 1000 / CYCLE_S) * TAU;
    const { s, tx, ty } = layer.view;
    const k = s * dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (greyPaths) paintGrey();
    for (let c = 0; c < copies; c++) {
      const ox = c * data.W;
      for (const [x, y, light, spot] of data.heat) {
        const r = dotRadius(light) * k;
        const px = (x + ox) * k + tx * dpr;
        const py = y * k + ty * dpr;
        const m = r * BLOOM;
        if (px < -m || py < -m || px > canvas.width + m || py > canvas.height + m) continue;
        const a = Math.min(1, light * (boosted(spot) ? 1.35 : 1));
        const rgb = mono ? '246,243,238' : colour(light);
        const glow = 1 - RIPPLE * (1 - wave(x, y, t));
        ctx.fillStyle = `rgba(${rgb},${(a * 0.22 * glow).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(px, py, m, 0, TAU);
        ctx.fill();
        ctx.fillStyle = `rgba(${rgb},${((0.35 + a * 0.65) * glow).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(px, py, r, 0, TAU);
        ctx.fill();
      }
      // Each place is a white node, 50% bigger than the dots around it (which the build moved aside).
      ctx.fillStyle = 'rgba(246,243,238,0.95)';
      for (const [x, y, r] of data.cores) {
        ctx.beginPath();
        ctx.arc((x + ox) * k + tx * dpr, y * k + ty * dpr, r * k, 0, TAU);
        ctx.fill();
      }
    }
  }

  // Animation: runs while the canvas is on screen, the tab is visible and motion is allowed.
  let running = false;
  let visible = false;
  let raf = 0;
  const frozen = performance.now();
  function redraw() {
    if (!running) draw(reduce.matches ? frozen : performance.now());
  }
  function loop(ms: number) {
    draw(ms);
    raf = requestAnimationFrame(loop);
  }
  function update() {
    const go = visible && !document.hidden && !reduce.matches;
    if (go && !running) {
      running = true;
      raf = requestAnimationFrame(loop);
    } else if (!go && running) {
      running = false;
      cancelAnimationFrame(raf);
      redraw();
    }
  }

  new ResizeObserver(resize).observe(canvas);
  new IntersectionObserver(([e]) => ((visible = e.isIntersecting), update())).observe(canvas);
  document.addEventListener('visibilitychange', update);
  reduce.addEventListener('change', update);
  resize();
  return layer;
}

// Desktop: one map filling its stage, brightening the hovered or open place.
export function initPlasma(figure: HTMLElement, data: MapData) {
  const canvas = figure.querySelector<HTMLCanvasElement>('canvas.am-plasma');
  if (!canvas) return;
  const spots = Array.from(figure.querySelectorAll<HTMLButtonElement>('[data-spot]'));
  let hover = -1;
  const layer = createHeatLayer(canvas, data, {
    boosted: (k) => k === hover || spots[k]?.getAttribute('aria-expanded') === 'true',
    onResize: (l) => (l.view = { s: l.width / data.W, tx: 0, ty: 0 }),
  });
  spots.forEach((s, k) => {
    const on = () => ((hover = k), layer.redraw());
    const off = () => (hover === k && (hover = -1), layer.redraw());
    s.addEventListener('pointerenter', on);
    s.addEventListener('pointerleave', off);
    s.addEventListener('focus', on);
    s.addEventListener('blur', off);
  });
  // Tooltips open and close on clicks (AboutMap.astro); redraw after so a static frame keeps up.
  document.addEventListener('click', () => requestAnimationFrame(layer.redraw));
  figure.classList.add('is-plasma');
}
