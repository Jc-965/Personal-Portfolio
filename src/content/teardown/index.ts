import type { TeardownStory } from './types.ts'
import { PARKIWELL } from './parkiwell.ts'

/** Projects told as a teardown, by portfolio.json project id. The other projects are chapters (src/content/chapters). */
export const TEARDOWNS: Readonly<Record<string, TeardownStory>> = { parkiwell: PARKIWELL }
