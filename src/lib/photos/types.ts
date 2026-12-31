import type { ImageMetadata } from 'astro';
import type { Cols, Tile } from './arrange';

// Merged, display-ready metadata for one photo. Only fields that exist are set.
export interface PhotoInfo {
  location?: string;
  subject?: string;
  camera?: string;
  lens?: string;
  film?: string; // only for medium: film
  aperture?: string; // "f/2.8"
  shutter?: string; // "1/250 s"
  iso?: string;
  date?: string; // "Mar 1, 2025" from EXIF, or "2023" from the filename/yml
}

export interface Photo {
  key: string; // path under photos/: "people/weddings/01-vows.jpg", or "people/01-anele.jpg" if loose
  file: string; // "anele__atlanta-ga__2024__hp5.jpg"
  slug: string; // "film-2023-01", or the custom url: from the yml
  customSlug: boolean; // slug set by url: (Studio → URLs), not the filename
  category: string; // "people"
  categoryTitle: string; // "People"
  categoryUrl: string;
  // Project fields are unset for loose photos (placed straight in a category folder).
  projectSlug?: string;
  projectTitle?: string;
  projectDescription?: string;
  url: string; // site path without base: /photo/people/anele/
  projectUrl?: string; // section anchor on the category page: /photo/people/#weddings
  image: ImageMetadata; // never read `.src` directly: that would ship the original
  width: number;
  height: number;
  color: string; // dominant colour, shown while the image loads
  medium: 'film' | 'digital';
  title?: string;
  year?: string;
  alt: string;
  info: PhotoInfo;
}

export interface Project {
  slug: string;
  category: string;
  title: string;
  description?: string;
  url: string; // anchor on the category page
  photos: Photo[]; // in layout order
  layout: GridLayout;
}

// Where each photo of a grid sits, per column count (from photos/layout.yml via arrange.ts).
// Arrays are aligned with the grid's photos, which are in desktop reading order.
export interface GridLayout {
  key: string; // the grid's key in layout.yml: "featured", "people", "people/anele"
  tiles: Record<Cols, Tile[]>;
  height: Record<Cols, { k: number; m: number }>;
  mobileRank: number[]; // each photo's position in the mobile reading order
}

export interface Category {
  slug: string; // "people"
  title: string; // "People"
  url: string;
  loose: Photo[]; // photos placed straight in the category folder, in layout order
  looseLayout: GridLayout;
  projects: Project[]; // only projects with photos
  photos: Photo[]; // the page's display order: loose photos, then projects in order
}

export interface PhotoData {
  categories: Category[]; // always all three, in CATEGORIES order (some may be empty)
  selected: Photo[]; // Featured
  selectedLayout: GridLayout;
}
