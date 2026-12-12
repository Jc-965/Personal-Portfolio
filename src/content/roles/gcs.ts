/**
 * Gameplay systems grounded in portfolio.json, with the game's rules supplied by Jesse.
 */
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
        'A local multiplayer game where every player leaves a trail as they move. Touching an opponent’s trail knocks a player out, so movement is part of the fight.',
      ],
      callouts: [],
    },
    {
      key: 'work',
      span: 2.6,
      eyebrow: 'movement and combat',
      lines: [
        'Built the grappling, tethering, and combat systems in Blueprints, Unreal Engine 5’s visual scripting system.',
        'These mechanics connect player movement with the game’s physics, its collisions, and the state of the match.',
      ],
      // The first value is the player the scene makes the active one by default.
      choices: [
        { label: 'Player 1', command: 'player', value: 'p1' },
        { label: 'Player 2', command: 'player', value: 'p2' },
      ],
      callouts: [
        { text: 'A grapple line swings the player from this ring', anchor: 'ring' },
        { text: 'The trail follows every move', anchor: 'trail' },
      ],
    },
    {
      key: 'impact',
      span: 1.8,
      eyebrow: 'keeping the match in sync',
      lines: [
        'Kept physics, collision feedback, and eliminations in sync. A hit changes what players see and who is still in the round at the same moment.',
      ],
      callouts: [
        { text: 'Touching the opponent’s trail counts as a hit', anchor: 'contact' },
        { text: 'The round marker fills at the same moment', anchor: 'marker' },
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
