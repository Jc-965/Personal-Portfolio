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
        'Blue Shield’s Android app has more than 500,000 users. From June to August 2026, the work covered the security of the APIs behind the app and its billing and payment flows.',
      ],
      callouts: [],
    },
    {
      key: 'work',
      span: 2.2,
      eyebrow: 'securing the APIs',
      lines: [
        'A replay engine tested more than 220 API endpoints. It sent each request with the same app session, first with the service JWT and then without it.',
        'Matching responses showed that an endpoint ignored the token. Moving authentication and credential management to the backend eliminated client-side credential exposure.',
      ],
      callouts: [
        { text: 'Every endpoint is tried with the token, then without it', anchor: 'replay' },
        { text: 'The credential leaves the app for the backend', anchor: 'safe' },
      ],
    },
    {
      key: 'impact',
      span: 2.2,
      eyebrow: 'billing and payments',
      lines: [
        'Redesigned and shipped the billing and payment flows.',
        'Fixed 12 crash and data-integrity risks, along with screen-loading failures.',
      ],
      callouts: [
        { text: 'The billing and payment screens, laid out in order', anchor: 'flow' },
        { text: 'Twelve lights, one for each risk, turn blue once fixed', anchor: 'risks' },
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
