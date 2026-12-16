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
        'Implemented dynamic MCP tool selection in LangGraph, reducing input token usage by 44% by binding only the tool groups relevant to each request.',
        'The agent graph coordinates model calls, tool execution, and memory recall, and marks tool output as untrusted before the model reads it.',
      ],
      // The first value is the scene's default cartridge.
      choices: [
        { label: 'Maps', command: 'tool', value: 'maps' },
        { label: 'Courses', command: 'tool', value: 'courses' },
        { label: 'Dining', command: 'tool', value: 'dining' },
        { label: 'Transit', command: 'tool', value: 'transit' },
      ],
      readout: ['Dynamic tool selection', 'Frame batching: 88% fewer re-renders'],
      callouts: [{ text: 'Select a cartridge to preview a tool group', anchor: 'tool' }],
    },
    {
      key: 'impact',
      span: 2.2,
      eyebrow: 'agent security and memory',
      lines: [
        'Developed a deterministic streaming guard against prompt and secret leakage, with zero failures across more than 550,000 tests.',
        'Implemented persistent agent memory using background fact extraction, pgvector retrieval, and user-controlled deletion.',
      ],
      callouts: [
        { text: 'Deterministic streaming guard', anchor: 'guard' },
      ],
    },
  ],
  restLocal: [0.62, 0.9, 0.96],
  panels: [],
  // Lilac glyph tint used during scene assembly.
  look: { tint: [0.66, 0.5, 1] },
  links: [],
  poster: {
    src: '/roles/scottylabs-ai/poster.webp',
    alt: '3D illustration of Bark as a desk device, with a pixel Scottish terrier on its display, four MCP tool cartridges, a streaming guard, and memory cards.',
  },
  scene: () => import('../../components/roles/worlds/scottylabs-ai.ts'),
}
