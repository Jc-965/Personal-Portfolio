import type { RoleStory } from '../../components/roles/types.ts'

export const BLUE_SHIELD: RoleStory = {
  id: 'blue-shield',
  acts: [
    {
      key: 'arrival',
      span: 1.4,
      lines: [
        'Blue Shield of California',
        'Software Engineer Intern',
        'Developed authentication testing infrastructure and redesigned billing and payment features for Blue Shield of California’s member-facing Android application.',
      ],
      callouts: [],
    },
    {
      key: 'work',
      span: 2.2,
      eyebrow: 'API security and authentication',
      lines: [
        'Developed an automated request-replay engine to test service-token validation across more than 220 API endpoints, identifying authentication flaws in an application with more than 500,000 users.',
        'Migrated authentication and credential management to the backend, eliminating client-side credential exposure.',
      ],
      callouts: [
        { text: 'Requests replayed with and without the token', anchor: 'replay' },
        { text: 'Backend credential management', anchor: 'safe' },
      ],
    },
    {
      key: 'impact',
      span: 2.2,
      eyebrow: 'billing and reliability',
      lines: [
        'Redesigned and shipped the member billing and payment workflows.',
        'Improved application stability by resolving 12 crash and data-integrity risks and fixing screen-loading failures.',
      ],
      callouts: [
        { text: 'Billing and payment screens', anchor: 'flow' },
        { text: 'One indicator per resolved risk', anchor: 'risks' },
      ],
    },
  ],
  restLocal: [0.62, 0.96, 0.95],
  panels: [],
  // Blue-white glyph tint used during scene assembly.
  look: { tint: [0.6, 0.76, 1.0] },
  links: [],
  poster: {
    src: '/roles/blue-shield/poster.webp',
    alt: '3D illustration of an Android phone, billing screens, API authentication tests, and backend credential storage.',
  },
  scene: () => import('../../components/roles/worlds/blue-shield.ts'),
}
