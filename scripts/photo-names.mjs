// Prints each photo's URL (from the first part of its filename; metadata itself lives in the ymls) and
// flags URLs used twice, without a full build. Reads photos/<category>/ and its project folders.
// To rename photos to the naming convention: npm run studio → Filenames.
// Usage: npm run photo-names

import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileOrder, slugFromFile } from '../src/lib/photos/format.ts';

const ROOT = 'photos';
const CATEGORIES = ['people', 'places', 'cars']; // keep in sync with CATEGORIES in src/lib/photos/load.ts
const isJpeg = (f) => /\.jpe?g$/i.test(f);
const ls = (p) => (existsSync(p) ? readdirSync(p) : []);

for (const d of ls(ROOT))
  if (statSync(join(ROOT, d)).isDirectory() && !CATEGORIES.includes(d))
    console.log(`! photos/${d}/ is not read; move its photos into ${CATEGORIES.join(', ')}`);

for (const cat of CATEGORIES) {
  const dir = join(ROOT, cat);
  const groups = [['', ls(dir).filter(isJpeg)]];
  for (const sub of ls(dir).filter((s) => statSync(join(dir, s)).isDirectory()))
    groups.push([`${sub}/`, ls(join(dir, sub)).filter(isJpeg)]);

  console.log(`\n${cat}/`);
  const seen = new Map();
  for (const [prefix, files] of groups)
    for (const file of files.sort(fileOrder)) {
      const slug = slugFromFile(file);
      const url = `/photo/${cat}/${slug}/`;
      const dup = seen.get(slug);
      console.log(`  ${prefix}${file}\n    ${url}${dup ? `  ! same URL as ${dup}` : ''}`);
      seen.set(slug, prefix + file);
    }
}
