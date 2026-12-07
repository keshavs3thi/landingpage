// The About page map: places Keshav has spent time, plus every resume entry that has a location.
// Places are photos/places.yml keys (case-insensitive) or carry their own lat/lng.
// Experiences come straight from src/data/resume.ts, so the map follows the resume.
//
// `years` drives the heatmap (src/lib/about-map.ts): the longer the stay, the bigger the patch and the
// hotter its centre. Both are mostly fixed, with time deciding the last 25%, so short stays stay visible.
// `note` is the place's tooltip line.
// `tag` is the always-on map label (shown in capitals), and `callout` is where its leader line goes:
// [dx, dy] from the dot to the line's elbow, in map viewBox units (the map is 1000 wide, y grows
// downward). Negative dx puts the label to the left of the elbow. Aim each one at open ocean.

// Dot sizes, in viewBox units, shared by the build (spacing around nodes) and the canvas renderer.
export const DOTS = {
  r: 2.8, // a matrix dot's radius
  rHot: 0.95, // extra radius at full heat
  node: 1.5, // a place's white node, relative to the dots around it
  gap: 1.2, // minimum clear space between a node and its neighbours
};
export const dotRadius = (light: number) => DOTS.r + DOTS.rHot * light;

export interface Place {
  place: string; // places.yml key, or a display name when lat/lng are given here
  years: number; // time spent there
  note?: string; // e.g. "I grew up here"
  tag?: string; // map label: city, country (city, state in the US); defaults to `place`
  callout?: [dx: number, dy: number]; // leader line's elbow, relative to the dot
  lat?: number;
  lng?: number;
}

export const PLACES: Place[] = [
  { place: 'SF Bay Area', years: 4, note: 'I’ve lived and worked here', lat: 37.6, lng: -122.0, tag: 'SF Bay Area, CA', callout: [-20, -18] },
  { place: 'Atlanta, GA', years: 2, note: 'I’ve studied here', tag: 'Atlanta, GA', callout: [21, 37] },
  { place: 'Eindhoven, Netherlands', years: 0.5, note: 'I’ve studied here', tag: 'Eindhoven, Netherlands', callout: [-39, 44] },
  { place: 'Stuttgart, Germany', years: 6 / 52, note: 'I’ve worked here', tag: 'Stuttgart, Germany', callout: [-52, 52] },
  { place: 'Mbabane, eSwatini', years: 2, note: 'I went to school here', tag: 'Mbabane, eSwatini', callout: [27, 32] },
  { place: 'New Delhi, India', years: 5, note: 'I grew up here', tag: 'New Delhi, India', callout: [20, 122] },
];
