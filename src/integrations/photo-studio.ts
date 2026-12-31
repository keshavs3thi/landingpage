// Studio: dev-only photo tools at /__studio (npm run studio; /__arrange redirects here). Hooks into the
// dev server only, so none of it exists in `astro build`. The page (src/studio/) has five sections:
// - Layout drags photos into columns, hides photos, manages projects (subcategories) and saves
//   photos/layout.yml; the site then follows that file exactly (see src/lib/photos/arrange.ts).
// - Metadata edits per-photo fields (film, camera, date, place, title, alt...) and writes them to the
//   folder's category.yml / project.yml `photos:` block, plus new places to photos/places.yml.
// - Inbox files new photos from ../photos-incoming/ into a category (studio-inbox.ts).
// - Filenames renames every photo to the naming convention in format.ts from its metadata, keeping
//   the ymls, layout and originals in step (studio-names.ts).
// - URLs gives a photo a custom URL slug instead of its filename (saved through the Metadata save).
//
// File changes are limited to renames inside one category folder, creating a project folder with
// its project.yml, removing a project folder once its photos have been moved out, and moving photos
// in from photos-incoming. Photos are never deleted.

import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AstroIntegration } from 'astro';
import sharp from 'sharp';
import { parseDocument } from 'yaml';
import { Refused, metaData, saveMeta, searchCities } from './studio-meta';
import { fileInbox, inboxList, inboxThumb } from './studio-inbox';
import { applyNames, planNames } from './studio-names';

type LoadModule = typeof import('../lib/photos/load');
type ArrangeModule = typeof import('../lib/photos/arrange');
type FormatModule = typeof import('../lib/photos/format');
type MapModule = typeof import('../lib/photos/map');
type Entry = import('../lib/photos/arrange').Entry;
type Layout = Record<string, { mobile?: Entry[]; desktop?: Entry[]; hidden?: string[] }>;

const ROOT = join(process.cwd(), 'photos');
const LOAD = '/src/lib/photos/load.ts';
const FORMAT = '/src/lib/photos/format.ts';
const HEADER = `# Where every photo sits in each photography grid, for phones (mobile: 2 columns) and everything
# wider (desktop: 3 columns). Written by Studio (npm run studio); safe to edit by hand.
# Photos stack in list order: each goes at the bottom of column \`col\` (1 = left) and spans \`span\`
# columns (1 = S, 2 = M, 3 = L). A photo spanning uneven columns trims the photos above it by up to
# 10% to level them; more than that is an error, and the build leaves a gap rather than guess.
# \`hidden\` lists photos kept in the folder but left off the site (no page, not in Featured).
# Photos missing from a list are added at the end of it; a grid missing entirely is laid out
# automatically. Grids: featured (paths under photos/), <category>, <category>/<project folder>.
`;

const plain = (s: string) => (/^[\w][\w./-]*$/.test(s) ? s : JSON.stringify(s));
const isJpeg = (f: string) => /\.jpe?g$/i.test(f);
const slugify = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

function toYaml(layout: Layout, order: string[]): string {
  const keys = [...order.filter((k) => layout[k]), ...Object.keys(layout).filter((k) => !order.includes(k))];
  let out = HEADER;
  for (const key of keys) {
    out += `\n${plain(key)}:\n`;
    for (const view of ['desktop', 'mobile'] as const) {
      const list = layout[key][view];
      if (!list) continue;
      if (!list.length) {
        out += `  ${view}: []\n`; // an empty project: arranged, just nothing in it yet
        continue;
      }
      out += `  ${view}:\n`;
      for (const e of list)
        out += `    - { photo: ${plain(e.photo)}, col: ${e.col}${(e.span ?? 1) > 1 ? `, span: ${e.span}` : ''} }\n`;
    }
    const hidden = layout[key].hidden;
    if (hidden?.length) out += `  hidden: [${hidden.map(plain).join(', ')}]\n`;
  }
  return out;
}

const send = (res: ServerResponse, status: number, type: string, body: string | Buffer) => {
  res.statusCode = status;
  res.setHeader('Content-Type', type);
  res.setHeader('Cache-Control', 'no-store');
  res.end(body);
};
const json = (res: ServerResponse, status: number, data: unknown) =>
  send(res, status, 'application/json', JSON.stringify(data));

const readBody = (req: IncomingMessage) =>
  new Promise<string>((ok, fail) => {
    let s = '';
    req.on('data', (c) => (s += c));
    req.on('end', () => ok(s));
    req.on('error', fail);
  });

export default function photoStudio(): AstroIntegration {
  return {
    name: 'photo-studio',
    hooks: {
      'astro:server:setup': ({ server, logger }) => {
        const mod = <T>(id: string) => server.ssrLoadModule(id) as Promise<T>;
        const thumbs = new Map<string, Promise<Buffer>>();

        // Every grid with all its photos (hidden ones too) in filename order, plus layout.yml.
        async function data() {
          const load = await mod<LoadModule>(LOAD);
          const src = await load.loadPhotoSources();
          const layout = load.readLayout();
          const photo = (p: import('../lib/photos/types').Photo, key: string) => ({
            id: load.gridIds(key, [p])[0],
            key: p.key,
            aspect: p.width / p.height,
            color: p.color,
            category: p.category,
            url: p.url,
          });
          const grids = [
            {
              key: 'featured',
              kind: 'featured',
              title: 'Featured',
              photos: load.featuredMembers(src, layout).map((p) => photo(p, 'featured')),
            },
            ...src.categories.flatMap((c) => [
              { key: c.slug, kind: 'category', category: c.slug, title: c.title, photos: c.loose.map((p) => photo(p, c.slug)) },
              ...c.projects.map((pr) => {
                const key = `${c.slug}/${pr.slug}`;
                return {
                  key,
                  kind: 'project',
                  category: c.slug,
                  folder: pr.slug,
                  name: pr.title,
                  description: pr.description ?? '',
                  title: `${c.title} › ${pr.title}`,
                  photos: pr.photos.map((p) => photo(p, key)),
                };
              }),
            ]),
          ];
          const all = src.categories.flatMap((c) =>
            [...c.loose, ...c.projects.flatMap((p) => p.photos)].map((p) => photo(p, 'featured')),
          );
          return { grids, all, layout, layoutFile: load.LAYOUT_FILE };
        }

        // Everything that would make the build warn or leave a gap.
        async function problemsIn(layout: Layout) {
          const arrange = await mod<ArrangeModule>('/src/lib/photos/arrange.ts');
          const { grids, all } = await data();
          const byId = new Map(all.map((p) => [p.id.toLowerCase(), p]));
          const hidden = new Set(
            Object.entries(layout).flatMap(([k, g]) => (k === 'featured' ? [] : (g.hidden ?? []).map((f) => `${k}/${f}`.toLowerCase()))),
          );
          const problems: string[] = [];
          for (const g of grids) {
            const grid = layout[g.key];
            if (!grid) continue;
            // Featured is whatever the layout lists (in both views); other grids are their folder.
            const photos = (
              g.key === 'featured'
                ? [...new Set([...(grid.desktop ?? []), ...(grid.mobile ?? [])].map((e) => e.photo.toLowerCase()))]
                    .map((id) => byId.get(id))
                    .filter((p) => !!p)
                : g.photos
            ).filter((p) => !hidden.has(p.key.toLowerCase()));
            const ids = photos.map((p) => p.id);
            const aspects = photos.map((p) => p.aspect);
            for (const n of arrange.COLUMN_COUNTS) {
              const view = arrange.VIEW[n];
              const entries = grid[view];
              if (!entries) continue;
              const { items, warnings } = arrange.resolve(ids, aspects, entries, n);
              for (const w of warnings) problems.push(`${g.key}.${view}: ${w}`);
              for (const e of arrange.place(items, n).errors)
                problems.push(`${g.key}.${view}: "${ids[items[e.i].i]}": ${e.message}`);
            }
          }
          return problems;
        }

        async function writeLayout(layout: Layout) {
          const { grids, layoutFile } = await data();
          writeFileSync(layoutFile, toYaml(layout, grids.map((g) => g.key)));
        }

        // After files move, re-read the photo folders (and Vite's list of photo imports).
        async function refresh() {
          for (const env of Object.values(server.environments ?? {}))
            for (const m of env.moduleGraph.getModulesByFile(join(process.cwd(), LOAD)) ?? [])
              env.moduleGraph.invalidateModule(m);
          (await mod<LoadModule>(LOAD)).reloadPhotoSources();
        }

        // ---- project (subcategory) and photo file operations ---------------------------------

        const CATEGORIES = new Set(['people', 'places', 'cars']); // keep in sync with load.ts
        function gridDir(key: string) {
          const [cat, folder, extra] = key.split('/');
          if (!CATEGORIES.has(cat) || extra !== undefined || folder === '' || folder?.startsWith('.') || key.includes('..'))
            throw new Refused(`not a category or project: ${key}`);
          const dir = join(ROOT, key);
          if (!existsSync(dir) || !statSync(dir).isDirectory()) throw new Refused(`no folder photos/${key}`);
          return dir;
        }
        const has = (dir: string, file: string) => readdirSync(dir).some((f) => f.toLowerCase() === file.toLowerCase());

        function createProject(category: string, title: string) {
          const catDir = gridDir(category);
          const name = title.trim();
          const folder = slugify(name);
          if (!folder) throw new Refused('Give the subcategory a name with at least one letter or digit.');
          if (readdirSync(catDir).some((f) => f.toLowerCase() === folder)) throw new Refused(`photos/${category}/${folder} already exists.`);
          const orders = readdirSync(catDir)
            .filter((f) => statSync(join(catDir, f)).isDirectory())
            .map((f) => Number(parseDocument(existsSync(join(catDir, f, 'project.yml')) ? readFileSync(join(catDir, f, 'project.yml'), 'utf8') : '').get('order')))
            .filter(Number.isFinite);
          mkdirSync(join(catDir, folder));
          writeFileSync(
            join(catDir, folder, 'project.yml'),
            `# What shows on the page\ntitle: ${JSON.stringify(name)}\n#description: One or two sentences shown beside the photos.\norder: ${Math.max(0, ...orders) + 1}  # position among this category's projects\n`,
          );
          return `${category}/${folder}`;
        }

        function renameProject(key: string, title: string, description: string) {
          if (!key.includes('/')) throw new Refused('Only subcategories can be renamed.');
          const path = join(gridDir(key), 'project.yml');
          if (!title.trim()) throw new Refused('The name can’t be empty.');
          const doc = parseDocument(existsSync(path) ? readFileSync(path, 'utf8') : '');
          if (!doc.contents) doc.contents = doc.createNode({}) as never;
          doc.set('title', title.trim());
          if (description.trim()) doc.set('description', description.trim());
          else doc.delete('description');
          writeFileSync(path, doc.toString());
        }

        function deleteProject(key: string) {
          if (!key.includes('/')) throw new Refused('Only subcategories can be deleted.');
          const dir = gridDir(key);
          const catDir = gridDir(key.split('/')[0]);
          const files = readdirSync(dir);
          const others = files.filter((f) => !isJpeg(f) && f !== 'project.yml' && f !== '.DS_Store' && f !== 'Thumbs.db');
          if (others.length) throw new Refused(`photos/${key} also holds ${others.join(', ')}; move those out first.`);
          const photos = files.filter(isJpeg);
          const clash = photos.filter((f) => has(catDir, f));
          if (clash.length) throw new Refused(`photos/${key.split('/')[0]} already has ${clash.join(', ')}; rename one first.`);
          for (const f of photos) renameSync(join(dir, f), join(catDir, f));
          for (const f of files.filter((f) => !isJpeg(f))) unlinkSync(join(dir, f)); // project.yml, OS junk
          rmdirSync(dir);
        }

        function movePhoto(from: string, to: string, file: string) {
          if (from.split('/')[0] !== to.split('/')[0]) throw new Refused('Photos can only move within their category.');
          if (!isJpeg(file) || file.includes('/') || file.includes('\\')) throw new Refused(`not a photo: ${file}`);
          const [a, b] = [gridDir(from), gridDir(to)];
          if (!existsSync(join(a, file))) throw new Refused(`photos/${from}/${file} doesn’t exist.`);
          if (has(b, file)) throw new Refused(`photos/${to} already has ${file}; rename one first.`);
          renameSync(join(a, file), join(b, file));
        }

        // ---- routes ------------------------------------------------------------------------------

        server.middlewares.use(async (req, res, next) => {
          const url = new URL(req.url ?? '/', 'http://x');
          if (url.pathname.startsWith('/__arrange')) {
            res.statusCode = 302; // the old name
            res.setHeader('Location', '/__studio');
            return res.end();
          }
          if (!url.pathname.startsWith('/__studio')) return next();
          try {
            if (url.pathname === '/__studio' || url.pathname === '/__studio/') {
              const css = readFileSync(join(process.cwd(), 'src/studio/studio.css'), 'utf8');
              return send(
                res,
                200,
                'text/html; charset=utf-8',
                `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Studio</title>` +
                  `<meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head>` +
                  `<body><div id="app">Loading…</div><script type="module" src="/src/studio/main.ts"></script></body></html>`,
              );
            }

            if (url.pathname === '/__studio/api/data') return json(res, 200, await data());

            if (url.pathname === '/__studio/thumb') {
              const key = url.searchParams.get('k') ?? '';
              const path = join(ROOT, key);
              if (!key || key.includes('..') || !path.startsWith(ROOT)) return send(res, 400, 'text/plain', 'bad key');
              if (!existsSync(path)) return send(res, 404, 'text/plain', 'not found');
              const stamp = `${key}:${statSync(path).mtimeMs}`;
              if (!thumbs.has(stamp))
                thumbs.set(stamp, sharp(path).rotate().resize(480, 480, { fit: 'inside' }).jpeg({ quality: 72 }).toBuffer());
              return send(res, 200, 'image/jpeg', await thumbs.get(stamp)!);
            }

            if (url.pathname === '/__studio/api/save' && req.method === 'POST') {
              const { layout } = JSON.parse(await readBody(req)) as { layout: Layout };
              // Refuse anything that wouldn't be gap-free or complete, so a save never ships a hole.
              const problems = await problemsIn(layout);
              if (problems.length) return json(res, 400, { problems });
              await writeLayout(layout);
              logger.info('photos/layout.yml saved');
              server.hot.send({ type: 'full-reload', path: '*' }); // open gallery tabs pick it up
              return json(res, 200, { ok: true });
            }

            // A file operation, then the layout the arranger worked out for after it (which also
            // keeps any unsaved arranging). The layout is checked against the folders as they are now.
            if (url.pathname === '/__studio/api/op' && req.method === 'POST') {
              const body = JSON.parse(await readBody(req)) as { op: string; layout: Layout; [k: string]: any };
              let created: string | undefined;
              let moved = false;
              if (body.op === 'create') created = createProject(body.category, String(body.title ?? ''));
              else if (body.op === 'rename') renameProject(body.grid, String(body.title ?? ''), String(body.description ?? ''));
              else if (body.op === 'delete') (deleteProject(body.grid), (moved = true));
              else if (body.op === 'move') (movePhoto(body.from, body.to, body.file), (moved = true));
              else throw new Refused(`unknown operation: ${body.op}`);
              logger.info(`studio: ${body.op} ${body.grid ?? body.file ?? body.title ?? ''}`);
              await refresh();
              const problems = await problemsIn(body.layout);
              if (!problems.length) await writeLayout(body.layout);
              server.hot.send({ type: 'full-reload', path: '*' });
              return json(res, 200, { ok: true, created, moved, problems });
            }

            // ---- Metadata section (studio-meta.ts) ----
            if (url.pathname === '/__studio/api/meta' && req.method === 'GET')
              return json(res, 200, await metaData(await mod<LoadModule>(LOAD), await mod<FormatModule>(FORMAT)));

            if (url.pathname === '/__studio/api/meta' && req.method === 'POST') {
              const written = await saveMeta(await mod<LoadModule>(LOAD), JSON.parse(await readBody(req)));
              logger.info(`studio: metadata saved to ${written.join(', ') || 'nothing'}`);
              await refresh();
              server.hot.send({ type: 'full-reload', path: '*' }); // open gallery tabs pick it up
              return json(res, 200, { ok: true, written });
            }

            // ---- Inbox section (studio-inbox.ts) ----
            if (url.pathname === '/__studio/api/inbox' && req.method === 'GET') {
              const grids = (await data()).grids.filter((g) => g.kind !== 'featured').map((g) => ({ key: g.key, title: g.title }));
              return json(res, 200, { ...(await inboxList()), grids });
            }

            if (url.pathname === '/__studio/inbox-thumb')
              return send(res, 200, 'image/jpeg', await inboxThumb(url.searchParams.get('f') ?? ''));

            if (url.pathname === '/__studio/api/inbox' && req.method === 'POST') {
              const { file, grid } = JSON.parse(await readBody(req)) as { file: string; grid: string };
              gridDir(String(grid)); // a real category or project folder
              const done = await fileInbox(String(file), String(grid));
              logger.info(`studio: filed ${done.key}${done.resized ? ' (resized; original in photo-originals)' : ''}`);
              await refresh();
              server.hot.send({ type: 'full-reload', path: '*' });
              return json(res, 200, { ok: true, ...done });
            }

            // ---- Filenames section (studio-names.ts) ----
            if (url.pathname === '/__studio/api/names' && req.method === 'GET') {
              const plan = await planNames(await mod<LoadModule>(LOAD), await mod<FormatModule>(FORMAT));
              return json(res, 200, {
                total: plan.renames.length,
                renames: plan.renames.filter((r) => r.from !== r.to),
                missingYear: plan.missingYear,
              });
            }

            if (url.pathname === '/__studio/api/names' && req.method === 'POST') {
              const load = await mod<LoadModule>(LOAD);
              const plan = await planNames(load, await mod<FormatModule>(FORMAT));
              const order = (await data()).grids.map((g) => g.key);
              const done = applyNames(plan, load.readLayout(), (l) => writeFileSync(load.LAYOUT_FILE, toYaml(l as Layout, order)));
              logger.info(`studio: renamed ${done.renamed} photo(s), ${done.originals} original(s)`);
              await refresh();
              server.hot.send({ type: 'full-reload', path: '*' });
              return json(res, 200, { ok: true, ...done });
            }

            if (url.pathname === '/__studio/api/cities')
              return json(res, 200, searchCities(url.searchParams.get('q') ?? ''));

            if (url.pathname === '/__studio/api/world')
              return json(res, 200, (await mod<MapModule>('/src/lib/photos/map.ts')).studioWorld());

            return send(res, 404, 'text/plain', 'not found');
          } catch (e) {
            if (e instanceof Refused) return json(res, 400, { problems: [e.message] });
            logger.error(String((e as Error).stack ?? e));
            return json(res, 500, { problems: [String((e as Error).message ?? e)] });
          }
        });

        logger.info('photo studio at /__studio');
      },
    },
  };
}
