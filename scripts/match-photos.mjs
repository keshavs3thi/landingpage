// Matches a new set of photos to the current photos/ by what's in the picture, not by filename, so
// metadata keyed by the old names can follow a photo through a rename (docs/photo-refresh-plan.md).
// Compares a 256-bit difference hash of each image (after EXIF rotation), with EXIF capture time and
// aspect ratio as cross-checks. Read-only: prints a report and writes the matches as JSON.
//
//   node scripts/match-photos.mjs <new-folder> [out.json]

import { readdir, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import exifr from 'exifr';
import sharp from 'sharp';

const NEW_DIR = process.argv[2];
const OUT = process.argv[3];
if (!NEW_DIR) {
  console.error('Usage: node scripts/match-photos.mjs <new-folder> [out.json]');
  process.exit(1);
}

const SURE = 40; // Hamming distance (of 256) at or under which a match is certain
const MAYBE = 70; // up to here: uncertain, needs a look
const GAP = 25; // the best match must beat the runner-up by this much to count as certain

async function* jpegs(dir) {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* jpegs(p);
    else if (/\.jpe?g$/i.test(e.name)) yield p;
  }
}

// 16 rows x 17 columns of grey, one bit per neighbouring pair: 256 bits.
async function fingerprint(file) {
  const meta = await sharp(file).metadata();
  const swap = (meta.orientation ?? 1) >= 5;
  const [width, height] = swap ? [meta.height, meta.width] : [meta.width, meta.height];
  const px = await sharp(file).rotate().greyscale().resize(17, 16, { fit: 'fill' }).raw().toBuffer();
  const bits = [];
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) bits.push(px[y * 17 + x] > px[y * 17 + x + 1] ? 1 : 0);
  let taken;
  try {
    const ex = await exifr.parse(file, ['DateTimeOriginal']);
    taken = ex?.DateTimeOriginal?.toISOString?.();
  } catch {}
  return { bits, aspect: width / height, taken };
}

const dist = (a, b) => a.reduce((n, v, i) => n + (v !== b[i]), 0);

async function scan(root) {
  const out = [];
  for await (const f of jpegs(root)) out.push({ path: relative(root, f).replaceAll('\\', '/'), ...(await fingerprint(f)) });
  return out;
}

const olds = await scan('photos');
const news = await scan(NEW_DIR);

const result = { certain: [], uncertain: [], new: [], removed: [] };
const claimed = new Map();

for (const n of news) {
  const ranked = olds
    .map((o) => ({ o, d: dist(n.bits, o.bits) }))
    .sort((a, b) => a.d - b.d);
  const [best, next] = ranked;
  const aspectOk = Math.abs(Math.log(best.o.aspect / n.aspect)) < 0.03;
  const timeOk = !n.taken || !best.o.taken || n.taken === best.o.taken;
  const row = { new: n.path, old: best.o.path, distance: best.d, runnerUp: next?.d, aspectOk, timeOk };
  if (best.d <= SURE && (!next || next.d - best.d >= GAP) && aspectOk && timeOk) result.certain.push(row);
  else if (best.d <= MAYBE) result.uncertain.push(row);
  else result.new.push({ new: n.path, closest: best.o.path, distance: best.d });
  if (best.d <= MAYBE) claimed.set(best.o.path, [...(claimed.get(best.o.path) ?? []), n.path]);
}

result.removed = olds.filter((o) => !claimed.has(o.path)).map((o) => o.path);
const doubles = [...claimed].filter(([, v]) => v.length > 1);

console.log(`old ${olds.length}, new ${news.length}`);
console.log(`certain ${result.certain.length}, uncertain ${result.uncertain.length}, new ${result.new.length}, removed ${result.removed.length}`);
for (const r of result.uncertain) console.log(`? ${r.new} ~ ${r.old} (d ${r.distance}, next ${r.runnerUp}, aspect ${r.aspectOk}, time ${r.timeOk})`);
for (const [o, v] of doubles) console.log(`! ${o} matched by ${v.join(', ')}`);
if (OUT) await writeFile(OUT, JSON.stringify({ ...result, doubles }, null, 2));
