// The About page map: places Keshav has lived, plus every resume entry that has a location.
// Places are photos/places.yml keys (case-insensitive) or carry their own lat/lng.
// Experiences come straight from src/data/resume.ts, so the map follows the resume.

export interface LivedPlace {
  place: string; // places.yml key, or a display name when lat/lng are given here
  lat?: number;
  lng?: number;
  years?: string; // TBD: e.g. "2019–2023"; left blank until supplied
}

export const LIVED: LivedPlace[] = [
  { place: 'SF Bay Area', lat: 37.6, lng: -122.0 },
  { place: 'Atlanta, GA' },
  { place: 'Eindhoven, Netherlands' },
  { place: 'Stuttgart, Germany' },
  { place: 'Mbabane, Eswatini' },
  { place: 'New Delhi, India' },
];
