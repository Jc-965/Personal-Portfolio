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
        'A local multiplayer game in Unreal Engine 5 built around physics-based movement, grappling, and trail-based combat, in which contact with an opponent’s trail eliminates a player.',
      ],
      callouts: [],
    },
    {
      key: 'work',
      span: 2.6,
      eyebrow: 'gameplay systems',
      lines: [
        'Implemented the grappling, tethering, and combat systems in Blueprints, the engine’s visual scripting language.',
        'Integrated these mechanics with physics simulation, collision detection, and match-state management.',
      ],
      // The first value is the player the scene makes the active one by default.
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
        'Synchronized physics interactions, collision feedback, and player elimination state, so that each trail collision updates the visual feedback and the round state together.',
      ],
      callouts: [
        { text: 'Trail contact eliminates a player', anchor: 'contact' },
        { text: 'Player elimination state', anchor: 'marker' },
      ],
    },
  ],
  restLocal: [0.62, 0.86, 0.7],
  panels: [],
  links: [],
  // Hot magenta glyphs as the panel forms.
  look: { tint: [1, 0.05, 0.62] },
  poster: {
    src: '/roles/gcs/poster.webp',
    alt: 'A cel-shaded comic panel of a game arena: a cyan player and a magenta player on chunky platforms, each trailing a ribbon, under a yellow grapple ring, with ink outlines and halftone shadows',
  },
  scene: () => import('../../components/roles/worlds/gcs.ts'),
}
