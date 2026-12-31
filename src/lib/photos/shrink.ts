// Web-sizing for source photos (spec §8: JPEG, sRGB, ~2400-3000px, q85-90), shared by
// `npm run resize-photos` and Studio's Inbox. The full-size original is kept outside the repo, in
// ../photo-originals/ under the same path it has under photos/.

import { existsSync } from 'node:fs';
import { mkdir, rename, stat, unlink } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import sharp from 'sharp';

export const LONG_EDGE = 3000;
export const QUALITY = 88;
export const MAX_BYTES = 8 * 1024 * 1024;
export const ORIGINALS = resolve(process.cwd(), '..', 'photo-originals');

// Orientation-corrected size, and whether the file is over the limits.
export async function needsShrink(path: string) {
  const [{ size }, meta] = await Promise.all([stat(path), sharp(path).metadata()]);
  const swap = (meta.orientation ?? 1) >= 5;
  const w = (swap ? meta.height : meta.width) ?? 0;
  const h = (swap ? meta.width : meta.height) ?? 0;
  return { w, h, size, over: Math.max(w, h) > LONG_EDGE || size > MAX_BYTES };
}

// Writes a web-sized copy of `src` to `dest` and moves the original to `original`. The copy is written
// first and the original moved second, so a failure leaves the original untouched or already safe.
// EXIF is kept (camera, lens, exposure, date: the build reads it and strips it from what it publishes).
export async function shrinkTo(src: string, dest: string, original: string) {
  if (existsSync(original)) throw new Error(`${original} already exists; move it away first so nothing is overwritten`);
  const tmp = `${dest}.resizing`;
  await sharp(src)
    .autoOrient()
    .resize({ width: LONG_EDGE, height: LONG_EDGE, fit: 'inside', withoutEnlargement: true })
    .withMetadata({ orientation: 1 })
    .jpeg({ quality: QUALITY, mozjpeg: true, chromaSubsampling: '4:4:4' })
    .toFile(tmp);
  await mkdir(dirname(original), { recursive: true });
  await rename(src, original).catch(async (e) => {
    await unlink(tmp);
    throw e;
  });
  await rename(tmp, dest);
}

export const originalFor = (keyUnderPhotos: string, root = ORIGINALS) => join(root, keyUnderPhotos);
