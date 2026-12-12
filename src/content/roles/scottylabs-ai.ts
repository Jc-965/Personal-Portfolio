/**
 * Bark's purpose, agent architecture, and safeguards, grounded in the supplied resumes.
 */
import type { RoleStory } from '../../components/roles/types.ts'

export const SCOTTYLABS_AI: RoleStory = {
  id: 'scottylabs-ai',
  acts: [
    {
      key: 'arrival',
      span: 1.4,
      lines: [
        'ScottyLabs AI',
        'Head of Agent Engineering',
        'Bark answers CMU students’ questions about campus maps, courses, dining, and transit. It fetches live campus data inside the conversation and remembers earlier chats.',
      ],
      callouts: [],
    },
    {
      key: 'work',
      span: 2.6,
      eyebrow: 'plugging in the right tool',
      lines: [
        'Lead 25 engineers as Bark’s architect and principal author.',
        'The LangGraph agent fetches live campus data through MCP tools. Connecting only the tools each question needs reduced input tokens by 44%.',
      ],
      // The first value is the cartridge the scene seats by default.
      choices: [
        { label: 'Maps', command: 'tool', value: 'maps' },
        { label: 'Courses', command: 'tool', value: 'courses' },
        { label: 'Dining', command: 'tool', value: 'dining' },
        { label: 'Transit', command: 'tool', value: 'transit' },
      ],
      readout: ['Frame batching cut frontend re-renders 88% while streaming'],
      callouts: [{ text: 'Choose the tool a question needs', anchor: 'tool' }],
    },
    {
      key: 'impact',
      span: 2.2,
      eyebrow: 'guard and memory',
      lines: [
        'A deterministic guard checks every streamed chunk for prompt and secret leakage. It recorded zero failures in more than 550,000 tests.',
        'Memory extracts facts from conversations automatically, retrieves them with pgvector, and lets the user delete any of them.',
      ],
      callouts: [
        { text: 'Every streamed chunk passes under the guard', anchor: 'guard' },
        { text: 'One card per remembered fact', anchor: 'memory' },
      ],
    },
  ],
  restLocal: [0.62, 0.9, 0.96],
  panels: [],
  // Lilac glyphs as the device forms.
  look: { tint: [0.66, 0.5, 1] },
  links: [],
  poster: {
    src: '/roles/scottylabs-ai/poster.webp',
    alt: 'A warm white desk device named Bark on a lilac pad: a pixel Scottish terrier on its amber dot display, a violet dial, a green maps cartridge plugged into its slot with three more in a rack, a guard bar with a clear tube and two counters, a caddy of memory cards, and a tartan strap with a terrier tag',
  },
  scene: () => import('../../components/roles/worlds/scottylabs-ai.ts'),
}
