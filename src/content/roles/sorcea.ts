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
        'Developed and redesigned 12 core screens across six production releases of Sorcea, a Flutter skincare application with more than 10,000 users. Reduced homepage load time by approximately 75% through concurrent data fetching, feed prefetching, and TTL caching.',
      ],
      callouts: [],
    },
    {
      key: 'work',
      span: 2.6,
      eyebrow: 'perceptual color matching',
      lines: [
        'Built a shade-matching pipeline that samples product swatch images and ranks shades by CIELAB color distance from the user’s skin tone.',
      ],
      // The first value is the scene's DEFAULT_TONE in components/roles/worlds/sorcea.ts.
      choices: [
        { label: 'Warm beige', command: 'tone', value: '#D2A07C' },
        { label: 'Light beige', command: 'tone', value: '#EDC9AE' },
        { label: 'Warm tan', command: 'tone', value: '#A97350' },
        { label: 'Deep brown', command: 'tone', value: '#6B4430' },
      ],
      callouts: [
        { text: 'Choose a skin tone', anchor: 'loupe' },
        { text: 'Closest CIELAB match', anchor: 'match' },
      ],
    },
    {
      key: 'impact',
      span: 2,
      eyebrow: 'search performance',
      lines: [
        'Implemented debounced search across more than 80,000 products, reducing API requests by over 70% and discarding outdated responses.',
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
  // Blush glyph tint used during scene assembly.
  look: { tint: [0.87, 0.5, 0.4] },
  links: [],
  poster: {
    src: '/roles/sorcea/poster.webp',
    alt: '3D illustration of cosmetic shade matching and product search, featuring a foundation palette, skin-tone sample, and mobile search interface.',
  },
  scene: () => import('../../components/roles/worlds/sorcea.ts'),
}
