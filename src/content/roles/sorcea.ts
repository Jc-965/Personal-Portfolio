/**
 * Sorcea's app, its shade matching, and its loading speed-ups, grounded in the supplied resumes.
 */
import type { RoleStory } from '../../components/roles/types.ts'

export const SORCEA: RoleStory = {
  id: 'sorcea',
  acts: [
    {
      key: 'arrival',
      span: 1.4,
      lines: [
        'Sorcea',
        'Software Engineer Intern, Mobile',
        'Sorcea is a skincare app built in Flutter, with more than 10,000 users. During the internship I shipped 12 core screens across six production releases.',
      ],
      callouts: [],
    },
    {
      key: 'work',
      span: 2.6,
      eyebrow: 'shade matching',
      lines: [
        'I built a shade-matching pipeline that samples a skin tone from an image.',
        'It then ranks shades by Delta-E, the CIELAB color distance, which measures how different two colors look.',
      ],
      // The first value is the scene's DEFAULT_TONE in components/roles/worlds/sorcea.ts.
      choices: [
        { label: 'Warm beige', command: 'tone', value: '#D2A07C' },
        { label: 'Light beige', command: 'tone', value: '#EDC9AE' },
        { label: 'Warm tan', command: 'tone', value: '#A97350' },
        { label: 'Deep brown', command: 'tone', value: '#6B4430' },
      ],
      callouts: [
        { text: 'Choose the skin tone the loupe samples', anchor: 'loupe' },
        { text: 'The ring lands on the closest shade', anchor: 'match' },
      ],
    },
    {
      key: 'impact',
      span: 2,
      eyebrow: 'a faster app',
      lines: [
        'I cut homepage load time by about 75% with concurrent data fetching, feed prefetching, and TTL caching.',
        'Search covers more than 80,000 products. I debounced it so a request is sent only after a pause in typing. That cut API calls by more than 70% while preventing stale results.',
      ],
      callouts: [
        { text: 'Homepage requests run side by side', anchor: 'load' },
        { text: 'A request is sent only when typing pauses', anchor: 'search' },
      ],
    },
  ],
  restLocal: [0.62, 0.92, 0.96],
  panels: [],
  // Warm blush glyphs as the still life forms.
  look: { tint: [0.87, 0.5, 0.4] },
  links: [],
  poster: {
    src: '/roles/sorcea/poster.webp',
    alt: 'A cosmetics still life on a terrazzo slab: a palette of eighteen foundation shades with a brass ring on the closest match, a ceramic tile with a fresh swatch, a brass loupe on a portrait card, a phone showing the Sorcea app, glass tubes of serum, a rail of glass beads, a dropper bottle, and an open jar of cream',
  },
  scene: () => import('../../components/roles/worlds/sorcea.ts'),
}
