# Photo refresh plan

Status: **part done (2026-12-31); waiting on Keshav to sort the 20 new photos.**

Progress so far:
- The new set arrived flat in `../photos-incoming/` (107 files, no category folders). `node scripts/match-photos.mjs ../photos-incoming <out.json>` matched 87 to existing photos (all at distance ≤ 20 of 256; every non-match ≥ 86), found 20 new, and 1 removed (`cars/06-zhp`).
- Backup: `../photos-backup-2026-12-31/`.
- Decisions: **keep the old filenames** for matched photos (titles, film, year, URLs, order, Featured and hidden all unchanged; this replaces step 3's renaming). **Don't set locations** for the new photos; list them for Keshav instead. Keshav sorts the new photos into category folders himself.
- Done: the 87 matched files were copied over their old names in `photos/`, `06-zhp` was deleted with its yml and layout entries, the cars mobile grid was re-levelled (technoviolet moved below duality), resize-photos ran (originals now in `../photo-originals/<category>/...`), and the build is clean.
- **Superseded (2026-12-31):** the 87 duplicates were deleted from `../photos-incoming/` (all byte-identical to files in `photos/` or `photo-originals/`). Filename metadata was migrated into the ymls. **Naming convention (revised same day):** `<medium>-<year>-<NN>.jpg`, numbered from 01 per category+medium+year in grid order; conventional names keep their number on later renames; renaming is blocked until every photo has a year. URL = filename without extension unless a custom `url:` is set in Studio → URLs (see `src/lib/photos/format.ts`). Studio gained **Inbox** (file the 20 new photos into a category) and **Filenames** (rename everything to the convention). Remaining flow: Keshav files the photos in Inbox and fills in Metadata, then asks Claude to run Filenames → Rename. Ignore the next bullet.
- (Old) Next: once Keshav has put the 20 new photos into `people/`, `places/`, `cars/` (or project) subfolders of `../photos-incoming/`, rerun the matcher to confirm they're the unmatched ones, copy them into `photos/` under their new names, run resize-photos and the build, then report (step 6). The 87 matched files are still loose in `../photos-incoming/`; ignore them (they match at distance ~0) and ask before emptying the folder.

Original instructions: when he says "read docs/photo-refresh-plan.md and implement it", check step 0, then do the steps in order.

## Goal

Replace the photography portfolio's photos with a new set. Some photos were added, some removed, and some renamed. Keep all the metadata already written: per-photo location, medium, film, title and date, project descriptions, folder defaults, Featured picks, and hidden photos. **Grid order does not need to be kept.**

## Where the new files go

Outside the repo, next to the existing `photo-originals/`:

```
Documents/landingpage/photos-incoming/
  people/   (project subfolders such as Anele/ and Waffle/ allowed)
  places/
  cars/     (720s/, e46/, g82/, ...)
```

The layout mirrors `photos/`. The files are full-resolution originals, not run through `resize-photos`.

## Where the metadata lives today (all keyed by filename)

- `photos/<category>/category.yml`: `photos:` map of per-photo fields for loose photos, plus folder defaults
- `photos/<category>/<project>/project.yml`: title, description, order, folder defaults, optional `photos:` map
- `photos/selected.yml`: curated list, paths relative to `photos/`
- `photos/layout.yml`: per-grid `desktop`/`mobile` placement, `featured` grid, and `hidden:` lists per grid
- `photos/places.yml`: location to lat/lng, keyed by location string, not by file (unaffected)
- Filenames also carry data (`src/lib/photos/format.ts` `parseFilename`): a leading number gives the sort order, then title, `_year`, `_film`, `_camera`. The slug from the filename is the photo's URL (`/photo/<category>/<slug>/`).

Note: `photos/people/` is gitignored completely, yml included, and all JPEGs are gitignored. Most of `photos/` exists only on this machine.

## Steps

0. **Check.** Confirm that `../photos-incoming/` exists and has JPEGs in category folders. If it doesn't, stop and tell Keshav.
1. **Back up.** Copy the whole current `photos/` folder to `../photos-backup-<YYYY-MM-DD>/`, with JPEGs and yml. Don't touch `../photo-originals/`.
2. **Fingerprint and match.** Write a script in `scripts/` (run with node; `sharp` and `exifr` are already dependencies):
   - For every old photo (`photos/**`, plus `../photo-originals/**` where it helps) and every new photo, compute a perceptual hash. A dHash/pHash on a small greyscale thumbnail after EXIF rotation works. Also read the EXIF `DateTimeOriginal` and the aspect ratio.
   - Match each new file to the old file with the closest hash. Treat a small Hamming distance as a match. Use EXIF time and aspect ratio as a cross-check and to break ties. Match across categories too, because a photo may have moved.
   - Sort the results into **certain**, **uncertain** (borderline distance or conflicting EXIF), **new** (no match) and **removed** (old file with no new match).
3. **Migrate the metadata** to the new filenames and folders. Use certain matches only, and hold uncertain ones until Keshav confirms them:
   - Move each matched photo's per-photo entry into the `photos:` map of the right `category.yml` or `project.yml` for its new location. If the photo moved to a folder whose defaults differ, write the old effective values explicitly so nothing changes silently.
   - Keep `project.yml` titles, descriptions, order and defaults. Create a `project.yml` for any new project folder, leaving title and description for Keshav (don't invent them).
   - Rewrite `selected.yml`, the `featured` grid membership and every `hidden:` list with the new paths. Drop entries for removed photos.
   - **Reset grid order:** remove the per-category and per-project `desktop`/`mobile` lists from `layout.yml` so they lay out automatically. Keep `featured` membership and `hidden`. Keep the featured order if it's simple to; otherwise let it reset too.
   - Remove yml entries for removed photos.
4. **Swap the files.** Replace the JPEGs in `photos/` with the new set in its new folder layout. Then run `npm run resize-photos`, which shrinks the files and moves the full-size originals to `../photo-originals/`. Afterwards, `../photos-incoming/` can be emptied, but only once Keshav confirms.
5. **Verify.** Run `npm run photo-names`, which flags duplicate URLs, film without a year and ignored filename parts. Then run `npm run build`, and fix any layout or metadata errors.
6. **Report to Keshav:**
   - new photos that need metadata (location, medium, ...), and new project folders that need a title and description
   - photos that were removed
   - uncertain matches for him to confirm
   - renamed photos whose **title, year or film came from the old filename** and now differs, and whose **URL changed**
   - new `location:` values missing from `places.yml` (suggest `npm run suggest-places` or Studio → Metadata → Place)
   - a reminder to rearrange the grids in Studio (`npm run studio`) and then `npm run deploy`

## Don't

- Commit or deploy without being asked.
- Invent titles, descriptions or locations for new photos.
- Put originals or the incoming folder inside the repo.
