# Process book migration plan

How to move a process book PDF onto the site as a continuous vertical scroll page, adapted to the site's colours, type and format. Written 2026-12-06.

## Starting point (what already exists)

- **A case-study template already exists.** The Workshop pages (`src/pages/workshop/[slug].astro`) are each built from one markdown file. They support a hero image, a hero video, a 3D model with an exploded view (`ModelViewer`), a facts block and an image gallery, all in the site's colours. Process books should build on this, not start from scratch.
- **The links are already waiting.** `src/data/projects.ts` has `/work/laptop/`, `/work/ball/`, `/work/speaker/` and `/work/notquitebrick/` set to `soon`. Once a page exists at `/work/<id>/`, changing its `status` to `live` turns it on.

## Assets to provide

| Asset | Why | Notes |
|---|---|---|
| **The source file** (InDesign, Figma or Illustrator), not just the PDF | Images cropped out of a PDF are low-res and stuck to their layout. The source gives full-res originals, editable text and separate layers. | If only the PDF exists, its structure can still be mapped, but images need re-exporting. |
| **Original images** at full size | The site already makes responsive AVIF/WebP versions, so send the largest available. | Photos, renders, sketch scans |
| **Diagrams as SVG or vector** | Lets them be recoloured for the dark background, with text that stays sharp and readable. | Anything with arrows, labels or charts |
| **Video clips** of prototypes, mechanisms or user testing | A short loop beats a strip of six stills. | 5–15s, muted is fine; compress before shipping |
| **CAD export (.glb)** for the hero product | Uses the existing 3D viewer; `npm run optimize-model` handles the file. | Optional, but it shows off the work |
| **Rewritten copy** | Print copy is too long for scrolling (see the cuts below). | Can be drafted from the PDF, then edited |
| **Metadata** | Title, category, year, role, disciplines, team, duration, tools | Matches the Lunet-style info block |
| **An accent colour** per project | The page picks up the same accent as the landing-page hover, so the two feel connected. | This is the TBD accent for each model |
| **A list of what's under NDA** | Some sponsor or studio work can't be public. | |

## Steps

1. **Audit the PDF page by page.** Mark each spread *keep*, *merge*, *transform* (for example, a sketch grid becomes a strip) or *cut*. Do this before designing anything. Put PDFs in `docs/process-books/` (outside `public/` so they never ship).
2. **Rebuild the story for skimmers.** A recruiter should get it in 30 seconds from the headings and images alone, then read more where interested. Typical order: hero → problem → research insight → ideation → iteration → final → outcome.
3. **Set up the content as blocks.** Add a `work` collection beside `workshop`. Each project is a markdown/MDX file made of reusable blocks: full-bleed image, two-up, text section, video loop, pinned sequence, before/after, sketch strip, 3D model, callouts. Once these exist, each new process book is mostly writing and file drops.
4. **Prepare the assets.** Recolour diagrams to the site palette (off-white lines, accent highlights on `#141414`). Decide how images with white backgrounds sit on the dark page (see below). Compress the videos.
5. **Build one project end to end** (the strongest one) and check it on a phone at 375px. Then fill in the rest.
6. **Optionally keep the PDF** as a "Download full process book" link at the bottom for anyone who wants every page.

## Adapting print to scroll

- **Colour:** the PDF is probably white and the site is dark. For images on white backgrounds, either cut them out as transparent images, set them on soft light panels on purpose, or reshoot them as renders. Don't drop white rectangles onto the dark page.
- **Layout:** multi-column spreads become one ~65-character text column alternating with full-width images (the Lunet rhythm the spec points to).
- **Annotations:** leader lines and tiny 7pt labels become hover/tap callouts on the image, or larger captions.
- **Chapter cover pages** become small numbered section headings ("03 — Iteration").

## Web features worth adding (most valuable first)

1. **Pinned image sequences.** An image stays in place while the text beside it scrolls, and the image changes in place (v1 → v2 → v3). The strongest way to show iteration and the best reason to use web over print.
2. **Video loops** in place of frame-by-frame stills of a mechanism or prototype.
3. **3D model with an exploded view as you scroll.** Most of this exists already.
4. **Before/after slider** for sketch vs. render, or prototype vs. final.
5. **Callouts on the final product** in place of print annotation lines.
6. **A slim section index or progress rail** that replaces the table of contents and lets readers jump around.
7. **Lightbox zoom** for dense sketch pages, so detail is available without crowding the page.
8. **A "Next project" footer** so recruiters keep going instead of bouncing back.
9. **Quiet reveals:** each block fades up about 12px once as it enters. That's it.

All of this can be done with CSS scroll-driven animations (`animation-timeline: view()`) plus a little vanilla JS. That fits the spec's limits: no React, only `transform` and `opacity` animated, and a reduced-motion fallback.

## What to cut

- Table of contents, page numbers, running headers, chapter cover pages
- Long methodology write-ups. Keep the insight, drop the process paragraphs.
- Template filler: generic personas, empathy maps nobody acted on, Gantt charts, bibliographies (link out instead)
- Every sketch. Show the 6–10 that tell the story; the lightbox or PDF can hold the rest.
- Repetition. Print often restates the problem in every chapter.
- On the web side: scroll-jacking, parallax on everything, custom cursors, counting-up stats. They work against the restraint that makes the site look credible.

## Would Framer help?

**Not for this site.**

- **Animations:** Framer's scroll effects are good and easy to use visually, but everything above is possible here with a few lines of CSS and stays consistent with the rest of the site. Framer Motion, the code library, is React-only, and the spec rules out React.
- **Content management:** Framer's CMS is easy to edit, but using it effectively means moving the whole site. Framer hosts sites itself, so it doesn't fit with GitHub Pages, and the custom work would be lost: the 3D hero, the photo pipeline and studio tool, the about-page map. It also costs monthly. The site already has a free content system: one folder per project with an `index.md` and images, as Workshop does.
- **Where it might make sense:** designing each case study visually without touching files. Even then, use Framer or Figma only to prototype one page's motion, then build it here.

## Next step

Put the PDF (and the source file if available) in `docs/process-books/`. Then produce the page-by-page keep/transform/cut audit and a draft outline for the first project, which will show which block types are actually needed before anything is built.
