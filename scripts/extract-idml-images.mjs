// Pulls images that are embedded in an InDesign IDML (not linked, so absent from the package's Links/
// folder) and writes them as WebP. InDesign stores them base64-encoded as BMP inside <Contents>; sharp
// can't read BMP, so it's decoded to raw pixels here first. Linked images only carry a tiny thumbnail in
// <Contents> and are skipped: use the file in Links/ for those.
//
// Usage: node scripts/extract-idml-images.mjs <file.idml> <out-dir> [--min-kb 50]
// Output names: <spread>-<image id>.webp, e.g. Spread_u1127-u1212.webp.

import { readFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import sharp from 'sharp';

const [file, outDir, ...rest] = process.argv.slice(2);
if (!file || !outDir) {
  console.error('Usage: node scripts/extract-idml-images.mjs <file.idml> <out-dir> [--min-kb 50]');
  process.exit(1);
}
const minKb = Number(rest[rest.indexOf('--min-kb') + 1]) || 50;

// Minimal zip reader: walk the central directory, inflate each entry.
function readZip(buf) {
  let eocd = buf.length - 22;
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  if (eocd < 0) throw new Error('not a zip file');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const entries = new Map();
  for (let i = 0; i < count; i++) {
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    entries.set(name, () => {
      const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const data = buf.subarray(start, start + size);
      return method === 8 ? inflateRawSync(data) : data;
    });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

// Uncompressed 24- or 32-bit BMP to raw RGB(A), top row first.
function decodeBmp(b) {
  if (b.toString('latin1', 0, 2) !== 'BM') throw new Error('not a BMP');
  const offset = b.readUInt32LE(10);
  const width = b.readInt32LE(18);
  const rawHeight = b.readInt32LE(22);
  const bpp = b.readUInt16LE(28);
  const compression = b.readUInt32LE(30);
  if (![24, 32].includes(bpp) || ![0, 3].includes(compression)) throw new Error(`unsupported BMP (${bpp}bpp, compression ${compression})`);
  const height = Math.abs(rawHeight);
  const bottomUp = rawHeight > 0;
  const channels = bpp / 8;
  const stride = Math.ceil((width * channels) / 4) * 4;
  const out = Buffer.alloc(width * height * channels);
  for (let y = 0; y < height; y++) {
    const src = offset + (bottomUp ? height - 1 - y : y) * stride;
    for (let x = 0; x < width; x++) {
      const s = src + x * channels;
      const d = (y * width + x) * channels;
      out[d] = b[s + 2];
      out[d + 1] = b[s + 1];
      out[d + 2] = b[s];
      if (channels === 4) out[d + 3] = b[s + 3];
    }
  }
  return { data: out, width, height, channels };
}

const zip = readZip(readFileSync(file));
mkdirSync(outDir, { recursive: true });
let written = 0;
for (const [name, read] of zip) {
  if (!name.startsWith('Spreads/')) continue;
  const xml = read().toString('utf8');
  for (const m of xml.matchAll(/<Image\b[^>]*Self="(\w+)"[^>]*>([\s\S]*?)<\/Image>/g)) {
    const [, id, body] = m;
    if (/<Link\b/.test(body)) continue; // linked: the real file is in Links/
    const contents = body.match(/<Contents>([\s\S]*?)<\/Contents>/)?.[1];
    if (!contents) continue;
    // The data is split over several CDATA sections; drop every marker (their letters are valid base64).
    const b64 = contents.replace(/<!\[CDATA\[|\]\]>/g, '').replace(/[^A-Za-z0-9+/=]/g, '');
    const bytes = Buffer.from(b64, 'base64');
    if (bytes.length < minKb * 1024) continue;
    const spread = name.replace(/^Spreads\/|\.xml$/g, '');
    const target = join(outDir, `${spread}-${id}.webp`);
    const img = bytes.toString('latin1', 0, 2) === 'BM' ? decodeBmp(bytes) : null;
    const pipeline = img
      ? sharp(img.data, { raw: { width: img.width, height: img.height, channels: img.channels } })
      : sharp(bytes);
    const info = await pipeline.webp({ quality: 88 }).toFile(target);
    console.log(`${target}  ${info.width}x${info.height}`);
    written++;
  }
}
console.log(written ? `${written} embedded image(s) written` : 'no embedded images found');
