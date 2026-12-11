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
        'A local multiplayer game where players leave trails as they move. Touching an opponent’s trail knocks a player out, making movement part of the fight.',
      ],
      callouts: [],
    },
    {
      key: 'work',
      span: 2.6,
      eyebrow: 'movement and combat',
      lines: [
        'Built grappling, tethering, and combat in Unreal Engine 5 Blueprints, the engine’s visual scripting system.',
        'These mechanics connect player movement with physics, collisions, and the state of the match.',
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
        'Physics, collision feedback, and eliminations update together. A hit changes what players see and whether a player is still in the round.',
      ],
      callouts: [
        { text: 'Touching the opponent’s trail is the hit', anchor: 'contact' },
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
