import type { RoleStory } from '../../components/roles/types.ts'

export const SORCEA: RoleStory = {
  id: 'sorcea',
  acts: [
    {
      key: 'arrival',
      span: 1.4,
      lines: [
        'Sorcea Labs',
        'Software Engineer Intern',
        'Developed and modernized 12 core screens across six production releases of Sorcea, a Flutter skincare application with more than 10,000 users. Reduced homepage load time by approximately 75% through concurrent data fetching, feed prefetching, and TTL caching.',
      ],
      callouts: [],
    },
    {
      key: 'work',
      span: 2.6,
      eyebrow: 'perceptual color matching',
      lines: [
        'Built an image-based shade-matching pipeline that samples skin tone and ranks cosmetic shades by CIELAB color distance to recommend the closest matches.',
      ],
      // The first value is the scene's DEFAULT_TONE in components/roles/worlds/sorcea.ts.
      choices: [
        { label: 'Warm beige', command: 'tone', value: '#D2A07C' },
        { label: 'Light beige', command: 'tone', value: '#EDC9AE' },
        { label: 'Warm tan', command: 'tone', value: '#A97350' },
        { label: 'Deep brown', command: 'tone', value: '#6B4430' },
      ],
      callouts: [
        { text: 'Select a skin tone to sample', anchor: 'loupe' },
        { text: 'Closest CIELAB match', anchor: 'match' },
      ],
    },
    {
      key: 'impact',
      span: 2,
      eyebrow: 'search performance',
      lines: [
        'Engineered debounced search across more than 80,000 products, reducing API requests by over 70% while preventing stale results.',
      ],
      // The first value is the scene's DEFAULT_QUERY in components/roles/worlds/sorcea.ts.
      choices: [
        { label: 'Serum', command: 'query', value: 'serum' },
        { label: 'Sunscreen', command: 'query', value: 'sunscreen' },
        { label: 'Cleanser', command: 'query', value: 'cleanser' },
        { label: 'Moisturizer', command: 'query', value: 'moisturizer' },
      ],
      callouts: [
        { text: 'Requests sent after typing pauses', anchor: 'request' },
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
    alt: 'A cosmetics still life on a terrazzo slab: a palette of eighteen foundation shades with a brass ring on the closest match, a ceramic tile with a fresh swatch, a brass loupe on a portrait card, a phone open on a search screen, glass tubes of serum, a rail of glass beads lettered with keystroke and request counters, a dropper bottle, and an open jar of cream',
  },
  scene: () => import('../../components/roles/worlds/sorcea.ts'),
}
