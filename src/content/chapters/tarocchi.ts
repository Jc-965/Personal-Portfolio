/**
 * Tarocchi's chapter. Its facts come from the Tarocchi repository (gameReducer.ts, SelectPage.tsx, ResultPage.tsx,
 * ClaudeChat.tsx, claude-backend/server.js, MusicPlayer.tsx). The card art is Sarah Seekins's PixelTarot pack,
 * used as edited derivatives under its licence and credited on the close act.
 */
import type { ChapterStory } from '../../components/chapter/types.ts'

export const TAROCCHI: ChapterStory = {
  id: 'tarocchi',
  name: 'Tarocchi',
  titleNoun: 'reading',
  acts: [
    {
      key: 'arrival',
      span: 1.6,
      backdrop: 0,
      lines: [
        'Tarocchi',
        'An interactive tarot game with branching scenes and AI-generated readings.',
        'Players choose a spread, ask a question, and move through illustrated scenes before the cards are read. Developed frontend features and interactive visual elements on a three-person team at HackCMU 2025.',
      ],
      callouts: [],
    },
    // The relief is fully raised at 34% of the act, the loop is complete from 55% to 68%, and the voxels have
    // returned by 96%. The rest point is within the loop.
    {
      key: 'magician',
      span: 2.6,
      backdrop: null,
      eyebrow: 'card artwork and animation',
      lines: [
        'The deck includes all 78 tarot cards, each with upright and reversed meanings.',
        'The card art is Sarah Seekins’s PixelTarot deck. CSS transforms and keyframe animations provide card tilt, parallax backgrounds, and particle effects.',
      ],
      callouts: [
        { text: 'Hover to separate the pixels', anchor: 'head' },
        { text: 'Click to scatter the card', anchor: 'robe' },
      ],
    },
    // The fifth card is face up at 78% of the act, and the spread holds until the branches act begins.
    {
      key: 'spread',
      span: 2.8,
      backdrop: 0,
      eyebrow: 'reading spreads',
      lines: [
        'The game offers three spreads, each with a different reading format.',
        'The Three-Card spread covers past, present, and future. The Compass spread examines influences behind and ahead, and the V spread compares two possible choices and their outcomes.',
      ],
      choices: [
        { label: 'Three-Card', command: 'spread', value: 'three' },
        { label: 'Compass', command: 'spread', value: 'compass' },
        { label: 'V spread', command: 'spread', value: 'v' },
      ],
      callouts: [{ text: 'Click a card to reveal it', anchor: 'deal' }],
    },
    {
      key: 'branches',
      span: 2.6,
      backdrop: 1,
      eyebrow: 'branching narrative',
      lines: [
        'Each reading follows a randomized sequence of illustrated settings, such as a castle and the countryside.',
        'Each scene presents three choices. A React reducer tracks the selected spread, randomized scene order, and player responses, which provide context for the final reading.',
      ],
      // gameReducer.ts chooses the scene count from the spread and carries every answer to the result.
      readout: [
        '3, 4, or 5 scenes per reading',
        'Scene order shuffled each time',
        'Choices provide context for the reading',
      ],
      callouts: [{ text: 'Hover to preview a setting', anchor: 'scene' }],
    },
    {
      key: 'close',
      span: 1.7,
      backdrop: 0,
      eyebrow: 'AI-generated readings',
      lines: [
        'An Express backend passes the player’s question, choices, and drawn cards to Claude, which generates the final reading in the guide’s voice.',
        'The team completed the game in two days.',
      ],
      callouts: [],
    },
  ],
  restLocal: [0.65, 0.62, 0.86, 0.62, 0.5],
  // The composite centres its window on each focus point. The table keeps the candles and the crystal ball in frame,
  // and the archway keeps its opening. The five scenes are the app's own backdrops, which a hovered plate shows.
  backdrops: [
    { src: '/Tarocchi/chapter/rooms/table.webp', focus: [0.55, 0.55], levels: [0.06, 0.62] },
    { src: '/Tarocchi/chapter/rooms/archway.webp', focus: [0.42, 0.55], levels: [0.04, 0.5] },
    { src: '/Tarocchi/chapter/scenes/castle.webp', focus: [0.5, 0.5], levels: [0.04, 0.6] },
    { src: '/Tarocchi/chapter/scenes/cave.webp', focus: [0.5, 0.5], levels: [0.04, 0.45] },
    { src: '/Tarocchi/chapter/scenes/city.webp', focus: [0.5, 0.5], levels: [0.06, 0.6] },
    { src: '/Tarocchi/chapter/scenes/forest.webp', focus: [0.5, 0.5], levels: [0.04, 0.42] },
    { src: '/Tarocchi/chapter/scenes/rural.webp', focus: [0.5, 0.55], levels: [0.06, 0.7] },
  ],
  // Panel order is the scene's: the Three-Card slots, the Compass slots (south, west, east, north), the V slots
  // (root, then each choice and its outcome), then the five scenes in SCENES order.
  panels: [
    'Past', 'Present', 'Future',
    'South · your past', 'West · left behind', 'East · what awaits', 'North · the advice',
    'Root', 'Choice A', 'Outcome A', 'Choice B', 'Outcome B',
    'Castle', 'Cave', 'City', 'Forest', 'Countryside',
  ],
  tags: ['React', 'TypeScript', 'Vite', 'Tailwind CSS', 'Claude API', 'Express'],
  links: [{ label: 'View source', href: 'https://github.com/Rusty-Wild-Whales/Tarocchi' }],
  credit: 'Card art by Sarah Seekins (cheepixel.art)',
  poster: { src: '/Tarocchi/chapter/poster.webp', alt: 'The Magician card from Tarocchi, with its pixels raised into a 3D relief.' },
  theme: {
    fontsHref: 'https://fonts.googleapis.com/css2?family=Jacquard+24&family=Alegreya:ital,wght@0,500;0,600;1,500&family=Pixelify+Sans:wght@500;600&display=swap',
    vars: {
      // A pixel blackletter title face, a serif body face, and a pixel sans for labels and buttons.
      '--ch-title': '"Jacquard 24", serif',
      '--ch-title-scale': '1.2',
      '--ch-title-weight': '400',
      '--ch-title-tracking': '0.01em',
      '--ch-body': '"Alegreya", Georgia, serif',
      '--ch-label': '"Pixelify Sans", monospace',
      '--ch-label-tracking': '0.06em',
      '--ch-accent': '#e8c26a',
      '--ch-ink': '#f1e9ff',
      '--ch-panel': 'rgba(20, 10, 34, 0.72)',
      '--ch-hairline': 'rgba(232, 194, 106, 0.38)',
    },
    // A violet glyph tint and a purple colour grade for the room backdrops.
    tint: [0.55, 0.36, 1.0],
    grade: [1.0, 0.86, 1.16],
  },
  scene: () => import('../../components/chapter/scenes/tarocchi.ts'),
}
