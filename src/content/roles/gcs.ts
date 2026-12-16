import type { RoleStory } from '../../components/roles/types.ts'

export const GCS: RoleStory = {
  id: 'gcs',
  acts: [
    {
      key: 'arrival',
      span: 1.4,
      lines: [
        'Game Creation Society',
        'Core Developer',
        'Developed gameplay systems for a local multiplayer game in Unreal Engine 5 featuring physics-based movement, grappling, and trail-based combat.',
      ],
      callouts: [],
    },
    {
      key: 'work',
      span: 2.6,
      eyebrow: 'gameplay systems',
      lines: [
        'Implemented the grappling, tethering, and combat mechanics in Blueprints, Unreal Engine’s visual scripting system.',
        'Integrated these mechanics with the engine’s physics simulation and collision detection.',
      ],
      // The first value is the scene's default active player.
      choices: [
        { label: 'Player 1', command: 'player', value: 'p1' },
        { label: 'Player 2', command: 'player', value: 'p2' },
      ],
      callouts: [
        { text: 'Select a player to grapple', anchor: 'ring' },
        { text: 'Trail collision volume', anchor: 'trail' },
      ],
    },
    {
      key: 'impact',
      span: 1.8,
      eyebrow: 'gameplay state management',
      lines: [
        'Integrated collision detection with match-state management so that contact with an opponent’s trail eliminates the player and updates the visual feedback.',
      ],
      callouts: [
        { text: 'Trail collision detected', anchor: 'contact' },
        { text: 'Player elimination state', anchor: 'marker' },
      ],
    },
  ],
  restLocal: [0.62, 0.86, 0.7],
  panels: [],
  links: [],
  // Magenta glyph tint used during scene assembly.
  look: { tint: [1, 0.05, 0.62] },
  poster: {
    src: '/roles/gcs/poster.webp',
    alt: 'Comic-style illustration of a game arena with two players, each leaving a trail, below a grapple ring.',
  },
  scene: () => import('../../components/roles/worlds/gcs.ts'),
}
