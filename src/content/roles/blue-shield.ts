/**
 * Android security and billing work at Blue Shield of California, grounded in the supplied resumes.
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
        'Software Engineer Intern, Android',
        'Blue Shield’s Android app has more than 500,000 users. From June to August 2026, the work covered the security of the APIs behind the app and its billing and payment flows.',
      ],
      callouts: [],
    },
    {
      key: 'work',
      span: 2.6,
      eyebrow: 'securing the APIs',
      lines: [
        'A replay engine tested more than 220 API endpoints. It sent each request with the same app session, first with the service JWT and then without it.',
        'Matching responses showed that an endpoint ignored the token. Moving authentication and credential management to the backend eliminated client-side credential exposure.',
      ],
      callouts: [
        { text: 'Each request goes out twice on one session', anchor: 'lanes' },
        { text: 'The credential leaves the app for the backend', anchor: 'vault' },
      ],
    },
    {
      key: 'impact',
      span: 1.8,
      eyebrow: 'billing and payments',
      lines: [
        'Redesigned and shipped the billing and payment flows.',
        'Fixed 12 crash and data-integrity risks, along with screen-loading failures.',
      ],
      callouts: [
        { text: 'The billing and payment screens, in order', anchor: 'flow' },
        { text: 'Twelve risks, each struck through once fixed', anchor: 'risks' },
      ],
    },
  ],
  restLocal: [0.62, 0.86, 0.95],
  panels: [],
  // Blue-white glyphs, the colour of the drawing's ink, as the sheet forms.
  look: { tint: [0.62, 0.78, 1.0] },
  links: [],
  poster: {
    src: '/roles/blue-shield/poster.webp',
    alt: 'A cyanotype drawing pinned to a maple drafting board: an exploded Android phone in white line, two replay lanes into a backend, a matrix of 220 endpoint ticks with red pencil rings, and a plan of billing and payment screens, beside a steel rule and a red pencil',
  },
  scene: () => import('../../components/roles/worlds/blue-shield.ts'),
}
