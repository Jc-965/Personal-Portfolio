/**
 * Content contract for a teardown: one phone app told in eight fixed acts. Teardown, TeardownCanvas, and the rig
 * read this shape. The rig's screen table and card keys are written for ParkiWell's screens (ScreenKey).
 */

export type ActKey = 'arrival' | 'hand' | 'day' | 'quiet' | 'glass' | 'proof' | 'coach' | 'close'

/** The teardown grammar fixes this order. Stories must list their acts in it. */
export const ACT_ORDER: readonly ActKey[] = ['arrival', 'hand', 'day', 'quiet', 'glass', 'proof', 'coach', 'close']

/** Surface a callout attaches to, addressed in that surface's half-extents, -1 to 1 on each axis. */
export type AnchorPlane = 'screen' | 'glass' | 'code' | 'chassis' | 'coach'

export interface Anchor {
  plane: AnchorPlane
  u: number
  v: number
}

export interface Callout {
  /** At most eight words. */
  text: string
  anchor: Anchor
}

export interface TeardownAct {
  key: ActKey
  /** Pinned scroll travel for this act, in viewport heights. */
  span: number
  /** Copy beside the object. In 'arrival' the first line is the chapter heading. */
  lines: string[]
  callouts: Callout[]
  /** Index into `TeardownStory.backdrops`, or null to hold the previous room as a dim field of outlines. */
  backdrop: number | null
}

export type ScreenKey = 'welcome' | 'home' | 'manage' | 'recovery' | 'community' | 'log' | 'coach' | 'results'

export interface TeardownScreen {
  key: ScreenKey
  src: string
  alt: string
  width: number
  height: number
}

export interface Pose2D {
  frames: number
  joints: number
  /** x then y for each joint of each frame, body centred, y up. */
  points: readonly number[]
}

export interface TeardownStory {
  id: string
  name: string
  acts: TeardownAct[]
  screens: TeardownScreen[]
  /** The 'day' act's cards in order. Each label has at most eight words. */
  cards: { screen: ScreenKey; label: string }[]
  /**
   * Full-colour room photographs. `focus` is the subject's centre, x from the left and y from the top, 0 to 1,
   * measured on the photograph as drawn, so on a mirrored room x counts on the mirrored image. `levels` is the
   * lightness range, 0 to 1, that the glyph ramp spans for this room: a cell at or below the first value draws no
   * glyph and a cell at or above the second draws the densest flat glyph. `mirror` draws the photograph flipped
   * left to right.
   */
  backdrops: { src: string; focus: [number, number]; levels: [number, number]; mirror?: boolean }[]
  /** Source excerpt drawn on the code layer. */
  code: string
  codeSource: string
  pose: Pose2D
  tags: string[]
  links: { label: string; href: string }[]
}
