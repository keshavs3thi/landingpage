// Site-wide constants. Each flag/string here is a one-line change.
export const SITE = {
  name: 'Keshav Sethi',
  oneLiner:
    'Designer. Splitting my time between Atlanta & the SF Bay Area. I also take pictures.',
  location: 'Atlanta / SF Bay Area',
  email: 'ksethi38@gatech.edu',
  resumeHref: '/resume.pdf', // public/resume.pdf; /resume/ mirrors it and offers it as a download

  title: 'keshav sethi', // home tab; other pages use docTitle() below
  description:
    'Keshav Sethi, designer splitting time between Atlanta and the SF Bay Area. Selected work and photography.',
  ogImage: '/og.png', // TBD: placeholder until final renders; replace with a hero screenshot

  underConstruction: true,
  bannerText: 'Site under construction: process books are being added.',
  showAbout: true, // TBD: About links to a stub page; set false to hide it until written
  grain: true,

  // Workshop (mini projects, /workshop/). Hidden = reachable by URL only: no nav link, not in the
  // sitemap, and marked noindex. Set true to put it in the nav.
  showWorkshop: false,

  // Places photography page: which view shows first, 'grid' or 'map'. TBD: decide the default.
  placesDefaultView: 'grid' as 'grid' | 'map',

  // About map: animated plasma colour in the heat around each place. Experiment: false = grey halo only.
  aboutMapPlasma: true,

  baseBg: '#141414', // dark stage; hover shifts to a deep tint of each accent
} as const;

// Browser tab titles: lowercase, most specific first, slash-separated: "cars / photo / keshav sethi".
export const docTitle = (...parts: (string | undefined)[]) =>
  [...parts, SITE.name].filter(Boolean).join(' / ').toLowerCase();
