// Studio's Inbox section, server side: photos dropped in ../photos-incoming/ (outside the repo) wait
// there until they're given a category. Filing one moves it into photos/<category>/ (or a project
// folder), web-sized like `npm run resize-photos`, with the full-size original moved to
// ../photo-originals/. It keeps its name until Studio → Filenames renames it.

import { copyFileSync, existsSync, readdirSync, renameSync, statSync, unlinkSync } from 'node:fs';
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import { needsShrink, originalFor, shrinkTo } from '../lib/photos/shrink';
import { Refused } from './studio-meta';

export const INCOMING = resolve(process.cwd(), '..', 'photos-incoming');
const ROOT = join(process.cwd(), 'photos');
const isJpeg = (f: string) => /\.jpe?g$/i.test(f);

function checkName(file: string) {
  if (!isJpeg(file) || /[\\/]/.test(file) || file.startsWith('.')) throw new Refused(`not a photo: ${file}`);
  const path = join(INCOMING, file);
  if (!existsSync(path)) throw new Refused(`${file} is no longer in photos-incoming.`);
  return path;
}

// Waiting photos (top level of photos-incoming only), oldest first, with their shape for the tiles.
export async function inboxList() {
  if (!existsSync(INCOMING)) return { folder: INCOMING, exists: false, photos: [] };
  const files = readdirSync(INCOMING).filter((f) => isJpeg(f) && statSync(join(INCOMING, f)).isFile());
  const photos = await Promise.all(
    files.map(async (file) => {
      const m = await sharp(join(INCOMING, file)).metadata();
      const swap = (m.orientation ?? 1) >= 5;
      const [w, h] = swap ? [m.height ?? 1, m.width ?? 1] : [m.width ?? 1, m.height ?? 1];
      return { file, aspect: w / h, added: statSync(join(INCOMING, file)).mtimeMs };
    }),
  );
  return { folder: INCOMING, exists: true, photos: photos.sort((a, b) => a.added - b.added || a.file.localeCompare(b.file)) };
}

export function inboxThumb(file: string) {
  return sharp(checkName(file)).rotate().resize(480, 480, { fit: 'inside' }).jpeg({ quality: 72 }).toBuffer();
}

// `dir` is a folder already checked by the caller ("people" or "people/anele").
export async function fileInbox(file: string, dir: string) {
  const src = checkName(file);
  const target = join(ROOT, dir);
  if (readdirSync(target).some((f) => f.toLowerCase() === file.toLowerCase()))
    throw new Refused(`photos/${dir} already has a ${file}; rename one of them first.`);
  const dest = join(target, file);
  const { over } = await needsShrink(src);
  if (over) {
    const original = originalFor(`${dir}/${file}`);
    if (existsSync(original)) throw new Refused(`${original} already exists; move it away first so nothing is overwritten.`);
    await shrinkTo(src, dest, original);
  } else {
    try {
      renameSync(src, dest);
    } catch {
      copyFileSync(src, dest); // another drive
      unlinkSync(src);
    }
  }
  return { key: `${dir}/${file}`, resized: over };
}
