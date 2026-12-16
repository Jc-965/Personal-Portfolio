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
        'Designed and taught programming courses in Python, C++, and JavaScript, focusing on algorithms and competitive problem-solving.',
      ],
      callouts: [],
    },
    {
      key: 'work',
      span: 2.6,
      eyebrow: 'curriculum development',
      lines: [
        'Developed hands-on coding labs in which students implement, run, and test each algorithm themselves.',
      ],
      // The first value is the scene's default algorithm.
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
      eyebrow: 'instruction',
      lines: [
        'Guided students through algorithm selection, implementation, testing, and correctness reasoning.',
      ],
      callouts: [
        { text: 'Verified program output', anchor: 'tick' },
        { text: 'Python, C++, and JavaScript', anchor: 'languages' },
      ],
    },
  ],
  restLocal: [0.6, 0.86, 0.9],
  panels: [],
  // Chalk-yellow glyph tint used during scene assembly.
  look: { tint: [0.92, 0.67, 0.12] },
  links: [],
  poster: {
    src: '/roles/coding-minds/poster.webp',
    alt: 'Chalkboard illustration of a bubble sort lesson, with bars of different heights beside the Python code.',
  },
  scene: () => import('../../components/roles/worlds/coding-minds.ts'),
}
