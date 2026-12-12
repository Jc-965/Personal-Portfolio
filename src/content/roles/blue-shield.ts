/**
 * Android security, billing, and reliability work at Blue Shield of California, grounded in the supplied resumes.
 */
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
        'Worked across Blue Shield’s Android app, which has more than 500,000 users, from the authentication behind its APIs to the screens members use to pay their bills.',
      ],
      callouts: [],
    },
    {
      key: 'work',
      span: 2.2,
      eyebrow: 'securing the APIs',
      lines: [
        'Built a replay engine that tested more than 220 API endpoints. It sent each request twice from the same app session, once with the service token and once without.',
        'Uncovered endpoints that ignored the token, then moved authentication and credential management to the backend so credentials no longer ship inside the app.',
      ],
      callouts: [
        { text: 'Each endpoint is tried with the token, then without it', anchor: 'replay' },
        { text: 'The credential moves from the app to the backend', anchor: 'safe' },
      ],
    },
    {
      key: 'impact',
      span: 2.2,
      eyebrow: 'billing and payments',
      lines: [
        'Redesigned and shipped the billing and payment flows, from reviewing a bill to making a payment.',
        'Resolved 12 crash and data-integrity risks and fixed screens that failed to load.',
      ],
      callouts: [
        { text: 'The billing and payment screens, in order', anchor: 'flow' },
        { text: 'Twelve lights, one per risk, turn blue when fixed', anchor: 'risks' },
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
