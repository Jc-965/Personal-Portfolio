/**
 * Leader routes for one act's callouts, in stage CSS px. The stage components (Teardown, Chapter, RoleJourney) draw
 * each route as an SVG path from its callout to its anchor.
 *
 * Wide stages keep the copy left of the product. Each leader leaves its callout on a horizontal stub to one shared
 * x, LEADER_GAP right of the act's widest callout, and runs straight to its anchor, so none runs behind another
 * callout. Callouts and anchors both run top to bottom in callout order, so no two runs cross.
 *
 * Phone stages stack the callouts under the product, so every anchor is above every callout, and two leaders that
 * run up one side of the stack cross unless one encloses the other. teardown.css therefore lists the anchored
 * callouts bottom to top while the leaders show. Each leader leaves its callout's left edge for its own lane in
 * the left gutter, runs up to its anchor's height, and turns right onto the anchor at the left edge of the part it
 * names, with the top anchor on the outermost lane. Lanes on the right would turn onto each anchor across the
 * screen it names, through the capture's own text.
 */
import { smoothRamp } from './timeline.ts'

export interface Box { left: number; top: number; right: number; bottom: number }
export interface Point { x: number; y: number }

/** CSS px between a wide callout's right edge and its leader's start. */
const LEADER_GAP = 8
/**
 * Phone lanes. The innermost lane is `inset` CSS px left of the callouts' left edge, clear of the + corner glyph
 * each panel draws 4 px outside its edge, and each lane outward is `step` px further left. At the 20 px phone
 * gutter four lanes run from x 14 to x 3.5. `gap` is the CSS px between a callout's left edge and its leader's
 * start.
 */
export const LANE = { inset: 6, step: 3.5, gap: 2 } as const

const middle = (box: Box) => (box.top + box.bottom) / 2

/**
 * Each callout's route as a polyline from its callout to its anchor, in callout order. An entry is null where its
 * callout or anchor is null, which hides that leader without moving the others, because a phone lane is assigned
 * by the callout's index and not by its place among the leaders shown.
 */
export function routeLeaders(callouts: readonly (Box | null)[], anchors: readonly (Point | null)[], narrow: boolean): (Point[] | null)[] {
  const shown = callouts.filter((box, i): box is Box => !!box && !!anchors[i])
  if (!shown.length) return callouts.map(() => null)
  if (!narrow) {
    const turn = Math.max(...shown.map((box) => box.right)) + LEADER_GAP
    return callouts.map((box, i) => {
      const anchor = anchors[i]
      return box && anchor ? [{ x: box.right + LEADER_GAP, y: middle(box) }, { x: turn, y: middle(box) }, anchor] : null
    })
  }
  const inner = Math.min(...shown.map((box) => box.left)) - LANE.inset
  return callouts.map((box, i) => {
    const anchor = anchors[i]
    if (!box || !anchor) return null
    const lane = inner - LANE.step * (callouts.length - 1 - i)
    return [{ x: box.left - LANE.gap, y: middle(box) }, { x: lane, y: middle(box) }, { x: lane, y: anchor.y }, anchor]
  })
}

/**
 * A leader draws in from its callout as the callout rides in, while the ride's y falls from LINE_START to LINE_END,
 * each callout in an act LINE_STEP later than the one before it. It holds its full length on the way out and fades
 * with its callout, so it never retracts from the anchor while the callout is still readable.
 */
const LINE_START = 0.4
const LINE_END = 0.24
const LINE_STEP = 0.025

/** The drawn share, 0 to 1, of callout `index`'s leader at its act's copy ride (actCopyRide), 0 without a ride. */
export function leaderDrawn(ride: { y: number } | undefined, index: number): number {
  if (!ride) return 0
  const start = LINE_START - LINE_STEP * index
  return ride.y > 0 ? 1 - smoothRamp(ride.y, start - (LINE_START - LINE_END), start) : 1
}
