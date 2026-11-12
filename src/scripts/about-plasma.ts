// About map heatmap. The SVG underneath already draws every dot in grey (the no-JS look); this paints
// the lit dots again on a canvas in a standard cold-to-hot heatmap scale. Each dot's heat comes from
// the build (src/lib/about-map.ts): time spent at the nearest place, falling off with distance. Slow
// plasma waves (sum of sines) ripple each dot's brightness, never its colour, so it moves without
// changing what the colours mean.
// Static under reduced motion; paused when off-screen or the tab is hidden.

import { dotRadius } from '../data/about-map';

type Heat = [x: number, y: number, light: number, spot: number];

// Heatmap scale, cold to hot: blue -> cyan -> green -> yellow -> red.
const STOPS: [number, [number, number, number]][] = [
  [0, [40, 70, 255]],
  [0.3, [0, 220, 255]],
  [0.5, [60, 255, 110]],
  [0.72, [255, 225, 0]],
  [1, [255, 45, 30]],
];
const CYCLE_S = 3; // seconds for the waves to drift through one cycle
const RIPPLE = 0.5; // how deep the brightness waves go: 0.55 = troughs at 45% brightness
const BLOOM = 1.4; // soft halo drawn around each dot, as a multiple of its radius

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

export function initPlasma(root: HTMLElement) {
  const canvas = root.querySelector<HTMLCanvasElement>('canvas.am-plasma');
  const ctx = canvas?.getContext('2d');
  if (!canvas || !ctx) return;
  const heat: Heat[] = JSON.parse(root.dataset.heat ?? '[]');
  const cores: [x: number, y: number, r: number][] = JSON.parse(root.dataset.cores ?? '[]');
  const W = Number(root.dataset.w);
  const spots = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-spot]'));
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');

  let hover = -1;
  spots.forEach((s, k) => {
    const on = () => ((hover = k), still());
    const off = () => (hover === k && (hover = -1), still());
    s.addEventListener('pointerenter', on);
    s.addEventListener('pointerleave', off);
    s.addEventListener('focus', on);
    s.addEventListener('blur', off);
  });
  // Tooltips open and close on clicks (AboutMap.astro); redraw after so a static frame keeps up.
  document.addEventListener('click', () => requestAnimationFrame(still));

  let scale = 1;
  function resize() {
    const r = canvas!.getBoundingClientRect();
    const dpr = Math.min(devicePixelRatio || 1, 2);
    canvas!.width = Math.round(r.width * dpr);
    canvas!.height = Math.round(r.height * dpr);
    scale = (r.width / W) * dpr;
    still();
  }

  function draw(ms: number) {
    const t = (ms / 1000 / CYCLE_S) * TAU;
    ctx!.clearRect(0, 0, canvas!.width, canvas!.height);
    ctx!.globalCompositeOperation = 'source-over'; // no additive mixing: a dot's colour is its heat
    const open = spots.findIndex((s) => s.getAttribute('aria-expanded') === 'true');
    for (const [x, y, light, spot] of heat) {
      const boost = spot === hover || spot === open ? 1.35 : 1;
      const a = Math.min(1, light * boost);
      const rgb = colour(light);
      const glow = 1 - RIPPLE * (1 - wave(x, y, t));
      const r = dotRadius(light) * scale;
      const px = x * scale;
      const py = y * scale;
      ctx!.fillStyle = `rgba(${rgb},${(a * 0.22 * glow).toFixed(3)})`;
      ctx!.beginPath();
      ctx!.arc(px, py, r * BLOOM, 0, TAU);
      ctx!.fill();
      ctx!.fillStyle = `rgba(${rgb},${((0.35 + a * 0.65) * glow).toFixed(3)})`;
      ctx!.beginPath();
      ctx!.arc(px, py, r, 0, TAU);
      ctx!.fill();
    }
    // Each place is a white node, 50% bigger than the dots around it (which the build moved aside).
    ctx!.globalCompositeOperation = 'source-over';
    ctx!.fillStyle = 'rgba(246,243,238,0.95)';
    for (const [x, y, r] of cores) {
      ctx!.beginPath();
      ctx!.arc(x * scale, y * scale, r * scale, 0, TAU);
      ctx!.fill();
    }
  }

  // Redraw once when animation is off (reduced motion, or paused) and something changed.
  let running = false;
  const frozen = performance.now();
  function still() {
    if (!running) draw(reduce.matches ? frozen : performance.now());
  }

  let visible = true;
  let raf = 0;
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
      still();
    }
  }

  new ResizeObserver(resize).observe(canvas);
  new IntersectionObserver(([e]) => ((visible = e.isIntersecting), update())).observe(canvas);
  document.addEventListener('visibilitychange', update);
  reduce.addEventListener('change', update);
  root.classList.add('is-plasma');
  resize();
  update();
}
