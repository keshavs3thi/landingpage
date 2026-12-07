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
