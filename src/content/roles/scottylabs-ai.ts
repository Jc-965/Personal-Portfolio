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
        'Lead 25 engineers as architect and principal author of Bark, Carnegie Mellon’s campus AI assistant. Bark answers questions about courses, dining, campus maps, and transit by retrieving live university data through MCP tools.',
      ],
      callouts: [],
    },
    {
      key: 'work',
      span: 2.6,
      eyebrow: 'AI agent architecture',
      lines: [
        'Designed a LangGraph agent with dynamic MCP tool selection. A planning step binds only the tool groups each request requires, reducing input tokens by 44%.',
        'The agent graph coordinates model calls, tool execution, and memory recall, and marks tool output as untrusted before the model reads it.',
      ],
      // The first value is the cartridge the scene seats by default.
      choices: [
        { label: 'Maps', command: 'tool', value: 'maps' },
        { label: 'Courses', command: 'tool', value: 'courses' },
        { label: 'Dining', command: 'tool', value: 'dining' },
        { label: 'Transit', command: 'tool', value: 'transit' },
      ],
      readout: ['Dynamic tool selection', 'Frame batching: 88% fewer re-renders'],
      callouts: [{ text: 'Select a cartridge to bind its tool', anchor: 'tool' }],
    },
    {
      key: 'impact',
      span: 2.2,
      eyebrow: 'agent security and memory',
      lines: [
        'Engineered a deterministic streaming guard against prompt and secret leakage, with zero failures across more than 550,000 tests.',
        'Implemented persistent agent memory with background fact extraction, pgvector retrieval, and user-controlled deletion.',
      ],
      callouts: [
        { text: 'Deterministic streaming guard', anchor: 'guard' },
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
