/**
 * Layout of the labels that hang under a stage's cards or panels, in stage px. A label hangs centred under its
 * card and shows while the card is developed, opaque, and whole in frame. It hides while a nearer card covers it,
 * so a label never draws over a card in front of its own and never names a card hidden behind another or leaving
 * the frame. Pure, so the label tests drive it with real teardown poses.
 */

/** One card or panel as the overlay sees it in a frame. Lengths are stage px. */
export interface CardShot {
  /** The label's anchor, under the card's centre. Null when behind the camera. */
  anchor: { x: number; y: number } | null
  /** Projected bounds. Null when a corner is behind the camera. */
  rect: { left: number; top: number; right: number; bottom: number } | null
  /** Camera depth of the card's centre, world units. */
  depth: number
  develop: number
  opacity: number
}

export interface LabelPlace {
  left: number
  top: number
  on: boolean
}

/**
 * A label shows once its card's develop reaches this. The teardown's cards reach 1 exactly as their hold starts,
 * where rounding can leave a sampled frame a hair short of 1, so the threshold sits just below it and the label is
 * on from the hold's first frame. A lower threshold shows a card's label before the card reaches the spotlight.
 */
const LABEL_DEVELOP = 0.999
/** A label shows only while its card is at least this opaque, so a fading card takes its label with it. */
const LABEL_OPACITY = 0.95
/**
 * CSS px every card label keeps from the stage edges, and the inset at which a card still counts as whole in
 * frame. A deck card stays opaque until it reaches the frame's edge, so its label leaves as the card comes within
 * this inset of the edge on its way out, and never pushes the next card's label off that card.
 */
const LABEL_EDGE = 12
/** CSS px two shown card labels keep between them. */
const LABEL_GAP = 8
/** A label's anchor sits this many of its card's unscaled half-heights below the card's centre. */
export const LABEL_DROP = 1.08
/**
 * A card covers another card's label once it is at least COVER_OPACITY opaque and COVER_DEPTH world units nearer
 * the camera, and either its rect holds the other card's centre or the label's box reaches more than
 * LABEL_COVER_SLACK inside its side edges. The centre test hides the label of a card hidden behind it even where
 * the label clears the nearer card's bottom edge by a pixel (card 2 under held card 3 at 1920 by 1080). In the
 * teardown's row, settled neighbours sit 0.05 apart in depth, so a settled card never covers another's label, and
 * a held card is at least 0.2 nearer than the row at every aspect.
 */
const COVER_OPACITY = 0.5
const COVER_DEPTH = 0.1
/**
 * CSS px a label must reach past a nearer card's side edge before that card covers it, so an overlap of a few
 * pixels at a corner does not hide the label for a whole hold. At 1440 by 900 the Manage label under its slot ends
 * 1 to 3 px inside the held Recovery card's left edge.
 */
const LABEL_COVER_SLACK = 8

const clamp = (value: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, value))

/**
 * Places label k of `sizes` under card k of `cards`, inside the stage. Null for a label whose anchor is behind
 * the camera. Shown labels are then pushed apart in order of x rather than card order, since a settling card can
 * sit right of the card held in front of it. The nearest card's label holds its place and the others make room on
 * either side, so a held card's label never shifts for a card settling behind it. Last, the row is kept off the
 * left edge and pushed back from the right edge. A hidden label keeps tracking its card while it fades out.
 */
export function layoutCardLabels(cards: readonly CardShot[], sizes: readonly { w: number; h: number }[], stage: { width: number; height: number }): (LabelPlace | null)[] {
  const places = sizes.map((size, k): LabelPlace | null => {
    const card = cards[k]
    const anchor = card?.anchor
    if (!anchor) return null
    const left = clamp(anchor.x - size.w / 2, LABEL_EDGE, stage.width - LABEL_EDGE - size.w)
    const top = clamp(anchor.y, LABEL_EDGE, stage.height - LABEL_EDGE - size.h)
    const rect = card.rect
    const inFrame = anchor.x >= 0 && anchor.x <= stage.width && anchor.y >= 0 && anchor.y <= stage.height
      && !!rect && rect.left >= LABEL_EDGE && rect.right <= stage.width - LABEL_EDGE && rect.top >= LABEL_EDGE && rect.bottom <= stage.height - LABEL_EDGE
    const covered = cards.some((other, j) => {
      const r = other.rect
      // A bound with no area (a chapter's point-sized panel) covers nothing.
      if (j === k || !r || r.right - r.left < 1 || r.bottom - r.top < 1 || other.opacity < COVER_OPACITY || other.depth >= card.depth - COVER_DEPTH) return false
      const behind = !!rect && (rect.left + rect.right) / 2 > r.left && (rect.left + rect.right) / 2 < r.right
        && (rect.top + rect.bottom) / 2 > r.top && (rect.top + rect.bottom) / 2 < r.bottom
      return behind || (left < r.right - LABEL_COVER_SLACK && left + size.w > r.left + LABEL_COVER_SLACK && top < r.bottom && top + size.h > r.top)
    })
    return { left, top, on: inFrame && card.develop >= LABEL_DEVELOP && card.opacity >= LABEL_OPACITY && !covered }
  })
  const row = places.flatMap((place, k) => (place?.on ? [{ place, w: sizes[k].w, depth: cards[k].depth }] : [])).sort((a, b) => a.place.left - b.place.left)
  const pin = row.reduce((nearest, item, i) => (item.depth < row[nearest].depth ? i : nearest), 0)
  for (let i = pin + 1; i < row.length; i++) row[i].place.left = Math.max(row[i].place.left, row[i - 1].place.left + row[i - 1].w + LABEL_GAP)
  for (let i = pin - 1; i >= 0; i--) row[i].place.left = Math.min(row[i].place.left, row[i + 1].place.left - row[i].w - LABEL_GAP)
  for (let i = 0; i < row.length; i++) row[i].place.left = Math.max(row[i].place.left, i === 0 ? LABEL_EDGE : row[i - 1].place.left + row[i - 1].w + LABEL_GAP)
  for (let i = row.length - 1; i >= 0; i--) {
    const limit = i === row.length - 1 ? stage.width - LABEL_EDGE - row[i].w : row[i + 1].place.left - row[i].w - LABEL_GAP
    row[i].place.left = Math.min(row[i].place.left, limit)
  }
  return places
}

/**
 * Places panel labels row by row. Labels that can show and whose anchors sit within a label's height of each other
 * form a row, which layoutCardLabels pushes apart, and labels in other rows keep their places. A label that cannot
 * show (undeveloped or faded) is placed alone, so a hidden anchor between two shown labels never chains them into
 * one row. The teardown's cards always hang in one row, but a chapter's compass of cards or a fan of scenes hangs
 * labels at several heights, and one row would push a label away from a card it does not overlap. Every card still
 * counts as cover for every label.
 */
export function layoutLabelRows(panels: readonly CardShot[], sizes: readonly { w: number; h: number }[], stage: { width: number; height: number }) {
  const rows: number[][] = []
  panels.forEach((panel, k) => {
    const y = panel.anchor?.y
    if (y === undefined) return
    if (panel.develop < LABEL_DEVELOP || panel.opacity < LABEL_OPACITY) {
      rows.push([k])
      return
    }
    const row = rows.find((r) => {
      const first = panels[r[0]]
      if (first.develop < LABEL_DEVELOP || first.opacity < LABEL_OPACITY) return false
      return r.some((j) => Math.abs((panels[j].anchor?.y ?? Infinity) - y) < Math.max(sizes[j]?.h ?? 0, sizes[k]?.h ?? 0))
    })
    if (row) row.push(k)
    else rows.push([k])
  })
  const places: (LabelPlace | null)[] = panels.map(() => null)
  for (const row of rows) {
    const members = new Set(row)
    const masked = panels.map((panel, k) => (members.has(k) ? panel : { ...panel, anchor: null }))
    layoutCardLabels(masked, sizes, stage).forEach((place, k) => { if (members.has(k)) places[k] = place })
  }
  return places
}
