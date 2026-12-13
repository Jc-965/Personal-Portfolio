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
        'Taught algorithms and competitive problem solving through project-based programming labs in Python, C++, and JavaScript.',
      ],
      callouts: [],
    },
    {
      key: 'work',
      span: 2.6,
      eyebrow: 'curriculum development',
      lines: [
        'Designed a project-based curriculum of structured coding labs in which students implement, run, and test each algorithm themselves.',
      ],
      // The first value is the algorithm the scene draws by default.
      choices: [
        { label: 'Bubble sort', command: 'algorithm', value: 'sort' },
        { label: 'Breadth-first search', command: 'algorithm', value: 'bfs' },
        { label: 'Binary search', command: 'algorithm', value: 'search' },
      ],
      callouts: [
        { text: 'Select an algorithm, then scroll', anchor: 'diagram' },
        { text: 'Current execution step', anchor: 'code' },
      ],
    },
    {
      key: 'impact',
      span: 1.8,
      eyebrow: 'algorithms and problem solving',
      lines: [
        'Guided students through selecting an approach, implementing it, and reasoning about why the solution is correct.',
      ],
      callouts: [
        { text: 'Verified program output', anchor: 'tick' },
        { text: 'Python, C++, and JavaScript', anchor: 'languages' },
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
