// Process book pages (/work/<id>/): pinned sequences, the section index, and the gallery lightbox.
// Everything works without this script (steps simply all show; thumbnails do nothing).

// ---- pinned sequences: the step crossing the middle of the screen is active ------------------------
// For the balls sequence, the active step also moves the spotlight on the pinned image.
document.documentElement.classList.add('wk-js');

for (const seq of document.querySelectorAll<HTMLElement>('[data-seq]')) {
  const steps = Array.from(seq.querySelectorAll<HTMLElement>('[data-step]'));
  const fig = seq.querySelector<HTMLElement>('[data-spot-fig]');
  const activate = (step: HTMLElement) => {
    for (const s of steps) s.classList.toggle('is-active', s === step);
    if (fig && step.dataset.spot) fig.style.cssText = step.dataset.spot;
  };
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) if (e.isIntersecting) activate(e.target as HTMLElement);
    },
    { rootMargin: '-45% 0px -45% 0px' },
  );
  for (const s of steps) io.observe(s);
}

// ---- primary focus: thin lines from each keyword down to the objective it answers ------------------
// Side by side, a line drops from the word, runs across a lane, and drops onto the objective's number.
// Stacked (narrow screens), each keyword starts its own indented row: the line leaves the word's left
// edge into a gutter, runs down it, and turns in to the number. Lanes are
// assigned to cross as little as possible; any crossing left gets a gap (a halo in the page colour).
type Pt = [number, number];
const crossings = (a: Pt[], b: Pt[]) => {
  let n = 0;
  for (let i = 1; i < a.length; i++)
    for (let j = 1; j < b.length; j++) {
      const [p, q, r, s] = [a[i - 1], a[i], b[j - 1], b[j]];
      const ah = p[1] === q[1], bh = r[1] === s[1];
      if (ah === bh) continue;
      const [h0, h1, v0, v1] = ah ? [p, q, r, s] : [r, s, p, q];
      const x = v0[0], y = h0[1];
      if (x > Math.min(h0[0], h1[0]) && x < Math.max(h0[0], h1[0]) && y > Math.min(v0[1], v1[1]) && y < Math.max(v0[1], v1[1])) n++;
    }
  return n;
};
const perms = (n: number): number[][] =>
  n <= 1 ? [[0]] : perms(n - 1).flatMap((p) => Array.from({ length: n }, (_, i) => [...p.slice(0, i), n - 1, ...p.slice(i)]));

for (const focus of document.querySelectorAll<HTMLElement>('[data-focus]')) {
  const svg = focus.querySelector<SVGSVGElement>('[data-focus-lines]')!;
  const keys = Array.from(focus.querySelectorAll<HTMLElement>('[data-key]'));
  const objs = Array.from(focus.querySelectorAll<HTMLElement>('[data-obj]'));
  const NS = 'http://www.w3.org/2000/svg';

  const draw = () => {
    const box = focus.getBoundingClientRect();
    const rel = (r: DOMRect) => ({ l: r.left - box.left, r: r.right - box.left, t: r.top - box.top, b: r.bottom - box.top });
    const nums = objs.map((o) => rel(o.querySelector('.wk-big-num')!.getBoundingClientRect()));
    const stacked = nums.length > 1 && nums[1].t >= nums[0].b;
    const textB = rel(focus.querySelector('.wk-focus-text')!.getBoundingClientRect()).b;
    const list = rel(focus.querySelector('.wk-objs')!.getBoundingClientRect());
    const links = keys
      .map((k) => {
        const rs = k.getClientRects();
        const kr = rel(rs[rs.length - 1]); // a wrapped keyword: start from its last line
        const ti = objs.findIndex((o) => o.dataset.obj === k.dataset.key);
        return { key: k, kx: (kr.l + kr.r) / 2, ky: kr.b + 4, kl: kr.l, km: (kr.t + kr.b) / 2, ti };
      })
      .filter((l) => l.ti >= 0);
    const n = links.length;
    const top = textB + 16, bottom = list.t - 16;
    const laneY = (i: number) => top + ((bottom - top) * (i + 1)) / (n + 1);

    // `order` assigns lanes: horizontal ones under the text (side by side), gutter ones (stacked).
    const route = (order: number[]) =>
      links.map((l, i) => {
        const num = nums[l.ti];
        if (!stacked) {
          const x = (num.l + num.r) / 2, y = laneY(order[i]);
          return [[l.kx, l.ky], [l.kx, y], [x, y], [x, num.t - 12]] as Pt[];
        }
        const gx = list.l + 6 + order[i] * 9, cy = (num.t + num.b) / 2;
        return [[l.kl - 6, l.km], [gx, l.km], [gx, cy], [num.l - 10, cy]] as Pt[];
      });
    let best = route(links.map((_, i) => i)), fewest = Infinity;
    for (const order of perms(n)) {
      const paths = route(order);
      let c = 0;
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) c += crossings(paths[i], paths[j]);
      if (c < fewest) [best, fewest] = [paths, c];
    }

    svg.replaceChildren();
    // The most-crossed line goes last, so its halo cuts the gap in the others.
    const crossed = best.map((p, i) => best.reduce((c, q, j) => c + (i === j ? 0 : crossings(p, q)), 0));
    const drawOrder = best.map((_, i) => i).sort((a, b) => crossed[a] - crossed[b]);
    for (const i of drawOrder) {
      const d = 'M' + best[i].map((p) => p.map((v) => Math.round(v * 10) / 10).join(' ')).join(' L');
      for (const cls of ['halo', 'line']) {
        const path = document.createElementNS(NS, 'path');
        path.setAttribute('d', d);
        path.setAttribute('class', cls);
        path.dataset.for = links[i].key.dataset.key;
        svg.append(path);
      }
      for (const p of [best[i][0], best[i][best[i].length - 1]]) {
        const dot = document.createElementNS(NS, 'circle');
        dot.setAttribute('cx', String(p[0]));
        dot.setAttribute('cy', String(p[1]));
        dot.setAttribute('r', '2.5');
        svg.append(dot);
      }
    }
  };

  // Hovering or focusing a keyword or an objective lights up the pair and the line between them.
  const hot = (id: string | undefined) => {
    for (const k of keys) k.classList.toggle('is-hot', k.dataset.key === id);
    for (const o of objs) o.classList.toggle('is-hot', o.dataset.obj === id);
    for (const p of svg.querySelectorAll<SVGPathElement>('path.line')) p.classList.toggle('is-hot', p.dataset.for === id);
  };
  for (const el of [...keys, ...objs]) {
    const id = el.dataset.key ?? el.dataset.obj;
    el.addEventListener('pointerenter', () => hot(id));
    el.addEventListener('pointerleave', () => hot(undefined));
    el.addEventListener('focusin', () => hot(id));
    el.addEventListener('focusout', () => hot(undefined));
  }

  new ResizeObserver(draw).observe(focus);
  document.fonts?.ready.then(draw);
}

// ---- section index: the last section heading above the upper third of the screen -------------------
const rail = new Map(
  Array.from(document.querySelectorAll<HTMLAnchorElement>('[data-rail]')).map((a) => [a.dataset.rail!, a]),
);
const heads = Array.from(document.querySelectorAll<HTMLElement>('[data-section]'));
let ticking = false;
const updateRail = () => {
  ticking = false;
  const line = innerHeight * 0.35;
  let current: string | undefined;
  for (const h of heads) if (h.getBoundingClientRect().top < line) current = h.id;
  for (const [id, a] of rail) {
    if (id === current) a.setAttribute('aria-current', 'true');
    else a.removeAttribute('aria-current');
  }
};
if (rail.size) {
  addEventListener('scroll', () => {
    if (!ticking) {
      ticking = true;
      requestAnimationFrame(updateRail);
    }
  }, { passive: true });
  updateRail();
}

// ---- the rail steps aside while a full-bleed image crosses the middle of the screen -----------------
const railEl = document.querySelector<HTMLElement>('.wk-rail');
const bleeds = document.querySelectorAll<HTMLElement>('.wk-image.is-bleed');
if (railEl && bleeds.length) {
  const over = new Set<Element>();
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) e.isIntersecting ? over.add(e.target) : over.delete(e.target);
      railEl.classList.toggle('is-hidden', over.size > 0);
    },
    { rootMargin: '-30% 0px -30% 0px' },
  );
  for (const b of bleeds) io.observe(b);
}

// ---- lightbox: thumbnails in a gallery open a viewer; arrows step within that gallery --------------
const box = document.querySelector<HTMLDialogElement>('[data-lightbox]');
if (box) {
  const img = box.querySelector<HTMLImageElement>('[data-lb-img]')!;
  const caption = box.querySelector<HTMLElement>('[data-lb-caption]')!;
  let items: HTMLButtonElement[] = [];
  let index = 0;
  let opener: HTMLElement | null = null;

  const show = (i: number) => {
    index = (i + items.length) % items.length;
    const t = items[index];
    img.src = t.dataset.full!;
    img.alt = t.dataset.alt ?? '';
    caption.textContent = `${index + 1} / ${items.length} · ${t.dataset.alt ?? ''}`;
  };

  document.addEventListener('click', (e) => {
    const thumb = (e.target as Element).closest<HTMLButtonElement>('.wk-thumb');
    if (!thumb) return;
    items = Array.from(thumb.closest('[data-gallery]')!.querySelectorAll<HTMLButtonElement>('.wk-thumb'));
    opener = thumb;
    show(items.indexOf(thumb));
    box.showModal();
  });
  box.querySelector('[data-lb-close]')!.addEventListener('click', () => box.close());
  box.querySelector('[data-lb-prev]')!.addEventListener('click', () => show(index - 1));
  box.querySelector('[data-lb-next]')!.addEventListener('click', () => show(index + 1));
  box.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') show(index - 1);
    if (e.key === 'ArrowRight') show(index + 1);
  });
  // A click on the backdrop (outside the image and buttons) closes it.
  box.addEventListener('click', (e) => {
    if (e.target === box) box.close();
  });
  box.addEventListener('close', () => opener?.focus());
}

// ---- feature loops ----------------------------------------------------------------------------------
// Muted loops play only while on screen (and only then download). Reduced motion: hold the poster,
// with controls to play on request.
const clips = document.querySelectorAll<HTMLVideoElement>('video[data-wk-video]');
if (clips.length) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    for (const v of clips) {
      v.controls = true;
      v.preload = 'metadata';
    }
  } else {
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const v = e.target as HTMLVideoElement;
          if (e.isIntersecting) v.play().catch(() => {});
          else v.pause();
        }
      },
      { rootMargin: '200px 0px' },
    );
    for (const v of clips) io.observe(v);
  }
}
