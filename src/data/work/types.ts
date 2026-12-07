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

export type Block =
  | { type: 'section'; id: string; label: string; title: string; intro?: string }
  | { type: 'prose'; text: string[] }
  | { type: 'quote'; text: string; follow?: string[]; label?: string }
  | { type: 'timeline'; phases: { name: string; duration: string; items: string[]; href?: string; future?: boolean }[] }
  | { type: 'stat'; value: string; text: string; source?: string }
  | { type: 'sequence'; image: Img; steps: { label: string; text?: string[]; chips?: string[] }[] }
  | { type: 'gallery'; title?: string; images: Img[] }
  | { type: 'chips'; label?: string; items: string[] }
  | {
      type: 'cards';
      columns?: number;
      items: { kicker?: string; title: string; lead?: string; text?: string; points?: string[]; slot?: Slot }[];
    }
  | { type: 'numbered'; items: string[] }
  | { type: 'image'; image: Img; bleed?: boolean }
  | { type: 'figure'; image: Img; text: string[]; label?: string }
  | { type: 'balls'; image: Img; balls: Ball[] }
  | { type: 'durometer'; label?: string; max: number; balls: Ball[] }
  | { type: 'slots'; layout: 'strip' | 'grid' | 'single'; slots: Slot[]; label?: string };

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
