// Building blocks for a process book page (/work/<id>/). A page is metadata plus an ordered list of
// blocks; src/components/work/Blocks.astro renders each type. Copy lives in the per-project data file.
import type { ImageMetadata } from 'astro';

export interface Img {
  src: ImageMetadata;
  alt: string;
  caption?: string;
}

// A labelled empty frame for an asset that's coming later. Hidden everywhere when the project's
// `showPlaceholders` is false.
export interface Slot {
  label: string;
  note?: string;
  ratio?: string; // CSS aspect-ratio, e.g. '4 / 3'
}

// A short muted loop. Until `src` exists, `slot` stands in (while placeholders show).
export interface Clip {
  src?: string; // built URL of the .mp4/.webm
  poster?: ImageMetadata; // still shown before play and under reduced motion
  alt: string;
  caption?: string;
  ratio?: string; // CSS aspect-ratio, e.g. '16 / 9'
  slot: Slot;
}

export interface Ball {
  id: string;
  name: string; // the emotion
  color: string; // swatch shown in the UI
  colorName: string;
  durometer: number; // Shore A
  hardness: string; // e.g. 'Medium'
  bounce: string;
  bounceLevel: number; // 0–4, for the little meter
  texture: string;
  note?: string;
  spot: { x: number; y: number; r: number }; // where the ball sits in the pinned image, in % of its width/height
  slots?: Slot[];
}

// A design objective: big number, short title, a TLDR for skimmers and optional detail copy.
export interface Objective {
  id: string; // anchor, e.g. 'obj-1'
  title: string;
  tldr: string;
  text: string;
}

// One toy on the market-research chart. x/y: its centre, w: its width, all in % of the chart.
export interface WhitespaceItem extends Img {
  cut?: ImageMetadata; // background-removed version shown on the chart; the lightbox shows `src`
  x: number;
  y: number;
  w: number;
}

export type Block =
  // `marks`: character indexes of `title` kept at full strength; the rest is tinted (an acronym reveal).
  // An empty `title` shows only the numbered label (when the next block is its own headline).
  | { type: 'section'; id: string; label: string; title: string; intro?: string; marks?: number[] }
  | { type: 'prose'; text: string[] }
  | { type: 'quote'; text: string; follow?: string[]; followLabel?: string; label?: string }
  | { type: 'timeline'; phases: { name: string; duration: string; items: string[]; href?: string; future?: boolean }[] }
  | { type: 'stat'; value: string; text: string; source?: string }
  | {
      type: 'sequence';
      image: Img;
      // `crop`: CSS object-position for the pinned photo.
      crop?: string;
      // `joins[i]` is a small connective ("and…", "so…") shown before text[i + 1].
      steps: { label: string; text?: string[]; joins?: string[]; chips?: string[] }[];
    }
  | { type: 'gallery'; title?: string; images: Img[] }
  | { type: 'chips'; label?: string; items: string[] }
  | {
      type: 'cards';
      columns?: number;
      numbered?: boolean; // show each kicker as a big number beside the text
      items: { kicker?: string; title: string; lead?: string; text?: string; points?: string[]; slot?: Slot }[];
    }
  // A statement whose keywords draw lines to the objectives below it. `text` marks a keyword as
  // [word](obj-id).
  | { type: 'focus'; label?: string; text: string; objectives: Objective[] }
  | {
      type: 'whitespace';
      title?: string;
      axes: { top: string; bottom: string; left: string; right: string };
      gap: { x: number; y: number; w: number; h: number; label: string }; // the empty space, in %
      items: WhitespaceItem[];
    }
  | { type: 'numbered'; items: string[]; label?: string; compact?: boolean }
  | { type: 'image'; image: Img; bleed?: boolean }
  | { type: 'figure'; image: Img; text: string[]; label?: string }
  | { type: 'balls'; image: Img; balls: Ball[] }
  | {
      type: 'durometer';
      label?: string;
      max: number;
      balls: Ball[];
      // Everyday reference objects shown under the bar; `at` below 0 sits off the soft end.
      refs?: { name: string; at: number; display?: string }[];
    }
  | { type: 'slots'; layout: 'strip' | 'grid' | 'single'; slots: Slot[]; label?: string }
  | { type: 'videos'; layout: 'grid' | 'single'; clips: Clip[]; label?: string };

export interface WorkPage {
  id: string; // matches the project id in src/data/projects.ts
  title: string;
  category: string;
  year: string;
  summary: string;
  facts: [label: string, value: string | string[]][];
  hero: { src: string; srcSmall?: string; width: number; height: number; alt: string };
  accent: string;
  showPlaceholders: boolean;
  blocks: Block[];
}
