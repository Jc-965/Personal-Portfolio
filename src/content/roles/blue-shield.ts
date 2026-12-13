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
        'Contributed to the security, reliability, and billing features of Blue Shield of California’s member-facing Android application.',
      ],
      callouts: [],
    },
    {
      key: 'work',
      span: 2.2,
      eyebrow: 'API security and authentication',
      lines: [
        'Developed an automated request-replay engine that assessed service-token validation across more than 220 API endpoints, uncovering authentication flaws in an app with more than 500,000 users.',
        'Eliminated client-side credential exposure by migrating authentication and credential management to the backend.',
      ],
      callouts: [
        { text: 'Replay with and without the token', anchor: 'replay' },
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
  // Blue-white glyphs, the colour of enamel under a cobalt rim, as the fitting forms.
  look: { tint: [0.6, 0.76, 1.0] },
  links: [],
  poster: {
    src: '/roles/blue-shield/poster.webp',
    alt: 'A clinical fitting in white enamel, cobalt, and chrome on a pale tray: a large Android phone in a dock with twelve status lights and glass cards of its billing and payment screens in a row beside it, a cobalt cabinet of 220 small white drawers with a scanner on a rail and a few drawers open and glowing red, a brass key on the phone, and a cobalt safe lettered BACKEND',
  },
  scene: () => import('../../components/roles/worlds/blue-shield.ts'),
}
