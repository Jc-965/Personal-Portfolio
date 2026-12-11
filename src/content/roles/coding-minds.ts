/**
 * Curriculum design and teaching at Coding Minds Academy, grounded in portfolio.json. No student outcome or metric
 * is claimed.
 */
import type { RoleStory } from '../../components/roles/types.ts'

export const CODING_MINDS: RoleStory = {
  id: 'coding-minds',
  acts: [
    {
      key: 'arrival',
      span: 1.4,
      lines: [
        'Coding Minds Academy',
        'Instructor',
        'I taught algorithms and competitive problem solving through projects students built in Python, C++, and JavaScript.',
      ],
      callouts: [],
    },
    {
      key: 'work',
      span: 2.6,
      eyebrow: 'learning by building',
      lines: [
        'I designed the curriculum around coding labs. In each one, students turn an algorithm into a program they write and run themselves.',
        'Each lesson connects the idea behind an algorithm to the code that makes it work.',
      ],
      // The first value is the algorithm the scene draws by default.
      choices: [
        { label: 'Bubble sort', command: 'algorithm', value: 'sort' },
        { label: 'Breadth-first search', command: 'algorithm', value: 'bfs' },
        { label: 'Binary search', command: 'algorithm', value: 'search' },
      ],
      callouts: [
        { text: 'Scroll to step through the algorithm', anchor: 'diagram' },
        { text: 'The marker shows which line is running', anchor: 'code' },
      ],
    },
    {
      key: 'impact',
      span: 1.8,
      eyebrow: 'putting ideas into practice',
      lines: [
        'I taught at Coding Minds Academy from June 2025 to February 2026.',
        'Each lab ends with a program the student wrote and ran, in Python, C++, or JavaScript.',
      ],
      callouts: [
        { text: 'A check mark confirms the result', anchor: 'tick' },
        { text: 'The languages students build in', anchor: 'languages' },
      ],
    },
  ],
  restLocal: [0.6, 0.86, 0.9],
  panels: [],
  // Yellow chalk glyphs as the board forms.
  look: { tint: [0.92, 0.67, 0.12] },
  links: [],
  poster: {
    src: '/roles/coding-minds/poster.webp',
    alt: 'A slate blackboard in an oak frame with a bubble sort lesson in chalk: bars of different heights with one pair in yellow and the sorted ones in blue, the Python for it beside them, and chalk, a felt eraser, and a pointer on the ledge',
  },
  scene: () => import('../../components/roles/worlds/coding-minds.ts'),
}
