/**
 * MyCommunity's chapter. Its facts come from the MyCommunity Android app's source (MapFragment, MyTroopActivity,
 * LoginActivity, BaseActivity, Troop, FirebaseUtil, NewsActivity, app/build.gradle, res/values/strings.xml). The
 * troop names and places on the map are decorative.
 */
import type { ChapterStory } from '../../components/chapter/types.ts'

export const MYCOMMUNITY: ChapterStory = {
  id: 'mycommunity',
  name: 'MyCommunity',
  titleNoun: 'trail map',
  acts: [
    {
      key: 'arrival',
      span: 1.6,
      backdrop: 0,
      lines: [
        'MyCommunity',
        'An Android prototype for Scout troop discovery and community service planning.',
        'MyCommunity combines a troop map, service-organization listings, and current news in a single Android application. It is designed to help families locate troops and to give leaders a starting point for service projects.',
      ],
      callouts: [],
    },
    // The creases open from 6% to 41% of the act, the half fold from 38% to 54%, and the land rises from 50% to
    // 78%. The rest point sits on the risen land.
    {
      key: 'unfold',
      span: 2.8,
      backdrop: 1,
      eyebrow: 'troop discovery',
      lines: [
        'The troop map is available to guests without an account.',
        'Built on the Google Maps SDK, the map treats location access as optional, so families can explore before signing in or sharing their location.',
      ],
      callouts: [{ text: 'Hover over the map to explore it', anchor: 'summit' }],
    },
    // The pins drop from 8% to 47% of the act, and the act rests with every pin down.
    {
      key: 'troops',
      span: 2.8,
      backdrop: null,
      eyebrow: 'geospatial troop mapping',
      lines: [
        'Troop profiles associate each troop’s name and contact details with a map location.',
        'The mapping layer converts Firebase troop records into Google Maps markers, fits them to the viewport, and highlights the leader’s own troop. A Firebase listener is designed to refresh the markers when records change.',
        'The troops shown here are sample data.',
      ],
      choices: [
        { label: 'Several troops', command: 'troops', value: 'many' },
        { label: 'One troop', command: 'troops', value: 'one' },
        { label: 'No troops', command: 'troops', value: 'none' },
      ],
      callouts: [{ text: 'Select a pin to focus on a troop', anchor: 'pin' }],
    },
    // The signs stand up from 10% to 47% of the act, and the readout finishes typing at about 48%.
    {
      key: 'app',
      span: 2.6,
      backdrop: 0,
      eyebrow: 'service planning',
      lines: [
        'Service-organization listings and a news feed support service-project planning.',
        'Troop leaders sign in with Google to maintain a profile with the troop’s description, contact email, and location.',
      ],
      // BaseActivity's navigation, VolunteerActivity's five static listings, and the profile sign-in flow.
      readout: [
        '4 sections for troops and service',
        '5 service organizations to explore',
        'Google Sign-In for troop profiles',
      ],
      callouts: [{ text: 'Hover to explore a screen', anchor: 'sign' }],
    },
    {
      key: 'close',
      span: 1.7,
      backdrop: 0,
      eyebrow: 'implementation',
      lines: [
        'Developed as a native Android application in Java.',
        'Google Maps provides the map layer, and Firebase provides the troop data model and listeners. The news feed loads New York Times stories through OkHttp and Gson, and Glide caches article images.',
        'The app remains a prototype. Live troop data requires Firebase Authentication to be connected to the database access rules.',
      ],
      callouts: [],
    },
  ],
  restLocal: [0.65, 0.82, 0.6, 0.66, 0.55],
  // The trailhead keeps its lantern, tent, and blank sign in frame. The map table keeps the folded map, the compass,
  // and the neckerchief.
  backdrops: [
    { src: '/MyCommunity/chapter/rooms/trailhead.webp', focus: [0.6, 0.55], levels: [0.03, 0.5] },
    { src: '/MyCommunity/chapter/rooms/map-table.webp', focus: [0.5, 0.55], levels: [0.04, 0.55] },
  ],
  // Panel order is the scene's: the eight decorative troops in TROOPS order, then the four screens in SCREENS order.
  panels: [
    'Troop 12 · Cedar Ridge',
    'Troop 41 · your troop',
    'Troop 77 · Lantern Lake',
    'Troop 104 · Birch Hollow',
    'Troop 215 · Fox Run',
    'Troop 308 · Granite Falls',
    'Troop 9 · Pine Bluff',
    'Troop 560 · Elk Meadow',
    'Welcome',
    'Troop Map',
    'Community Service',
    'My Troop',
  ],
  tags: ['Java', 'Android', 'Google Maps', 'Firebase', 'Google Sign-In', 'OkHttp', 'Gson', 'Glide'],
  links: [],
  poster: { src: '/MyCommunity/chapter/poster.webp', alt: 'A paper trail map unfolded into raised terrain, with red troop pins and one azure pin standing on it' },
  theme: {
    fontsHref: 'https://fonts.googleapis.com/css2?family=Big+Shoulders+Stencil+Display:wght@700;800&family=Bitter:ital,wght@0,400;0,600;1,400&family=Overpass+Mono:wght@400;600&display=swap',
    vars: {
      '--ch-title': '"Big Shoulders Stencil Display", "Arial Narrow", sans-serif',
      // Big Shoulders is a condensed face and sets about 0.8 times as wide as the default title face.
      '--ch-title-scale': '1.25',
      '--ch-title-weight': '800',
      '--ch-title-tracking': '0.02em',
      '--ch-body': '"Bitter", Georgia, serif',
      '--ch-label': '"Overpass Mono", monospace',
      '--ch-accent': '#e2774a',
      '--ch-ink': '#f1ead9',
      '--ch-panel': 'rgba(16, 24, 14, 0.74)',
      '--ch-hairline': 'rgba(226, 119, 74, 0.4)',
    },
    // A moss-green decode and edge floor, and the room's ink graded warm, for a campsite at dusk.
    tint: [0.42, 0.6, 0.18],
    grade: [1.08, 1.0, 0.8],
  },
  scene: () => import('../../components/chapter/scenes/mycommunity.ts'),
}
