// Where the usable pieces of a landmark are. Landmarks.tsx places the models from the same numbers, so a prompt
// always appears at the thing it names.
import { COMPANION, beside, type Site } from './worldLayout.ts'

const RADIANS = Math.PI / 180

/** The way a site faces in radians, measured like the walker's yaw. */
export const siteYaw = (site: Site) => site.heading * RADIANS

/** The log seat of a camp, as steps forward and to the right of the fire. It lies on the visitor's side. */
export const LOG_SEAT = [-1.4, 0] as const
/** Where a boat lies on the shore of a river landing, as steps forward and to the right of the site. */
export const BEACH = [-.8, 0] as const

/** The eye of someone seated, above the ground under the seat: on the bench, and on the log by the fire. */
export const BENCH_EYE = 1.55
export const LOG_EYE = 1.3

/** Where the easel stands beside a trailhead's signpost. */
export const easelAt = (site: Site) => beside(site, COMPANION.trailhead![0], COMPANION.trailhead![1])
/** Where the canoe floats at the end of a dock. */
export const mooringAt = (site: Site) => beside(site, COMPANION.dock![0], COMPANION.dock![1])

// The deck of a jetty in the frame of its dock: it starts just behind the site, runs out along the heading, and is
// `half` wide to each side. `top` is the height of the planks above the ground at the site.
const DECK = { from: -.7, to: 6.7, half: .8, top: .545 }

/** The deck of one jetty: the dock it belongs to, and the direction it runs out in. */
export interface Deck { x: number; z: number; sin: number; cos: number }

/** The decks of a world, one for every dock among its sites. */
export const decksOf = (sites: readonly Site[]): Deck[] => sites.filter(site => site.kind === 'dock')
  .map(site => ({ x: site.x, z: site.z, sin: Math.sin(siteYaw(site)), cos: Math.cos(siteYaw(site)) }))

/**
 * Height of the jetty deck over a point, or -Infinity where no deck is. A jetty stands on the ground at its dock,
 * so `ground` gives the height there with whatever the visitor has sculpted.
 */
export function deckHeight(decks: readonly Deck[], x: number, z: number, ground: (x: number, z: number) => number) {
  for (let i = 0; i < decks.length; i++) {
    const deck = decks[i]
    const dx = x - deck.x, dz = z - deck.z
    const along = dx * deck.sin - dz * deck.cos
    if (along < DECK.from || along > DECK.to || Math.abs(dx * deck.cos + dz * deck.sin) > DECK.half) continue
    return ground(deck.x, deck.z) + DECK.top
  }
  return -Infinity
}
