/**
 * Pure state for the pointer effects on the hero canvas. The glyph field is
 * pulled toward the pointer, and a press pushes the glyphs around it outward
 * and lets them settle, like the click ripple on the page background's grid.
 * Positions are CSS pixels with the origin at the bottom left, as in
 * gl_FragCoord.
 */

export interface PointerFx {
  /** Where the pointer is. */
  x: number
  y: number
  /** Centre of the pull. It trails the pointer, which smooths the field's motion. */
  px: number
  py: number
  /**
   * Strength of the pull, eased toward `targetPull`. The target is 1 while a
   * fine pointer is on the page and the hero is in view, and 0 otherwise.
   */
  pull: number
  targetPull: number
  press: { x: number; y: number; startedAt: number } | null
}

/** Scale of the pull in CSS pixels. The pull peaks at about 0.58 of this distance and fades out by about twice it. */
export const PULL_RADIUS = 120
/** How far the field moves toward the pointer at the peak, in CSS pixels. */
export const PULL_DEPTH = 12
/** Reach of a press the instant it lands, in CSS pixels. */
export const PRESS_RADIUS = 130
/** How far the cells nearest a press move at full strength, in CSS pixels. */
export const PRESS_PUSH = 16
/** Relax rate per second. Matches the background ripple's 0.95 per frame at 60 fps. */
export const PRESS_DECAY = 3.1

export function createPointerFx(): PointerFx {
  return { x: -1e4, y: -1e4, px: -1e4, py: -1e4, pull: 0, targetPull: 0, press: null }
}

/**
 * Eases the pull in or out and moves its centre toward the pointer. `dt` is
 * seconds since the last frame. While the pull is off the centre snaps to the
 * pointer, so the pull never sweeps in from where the pointer last left.
 */
export function easePull(fx: PointerFx, dt: number): void {
  const ease = 1 - Math.exp(-dt * 6)
  fx.pull += (fx.targetPull - fx.pull) * ease
  if (Math.abs(fx.pull - fx.targetPull) < 0.002) fx.pull = fx.targetPull
  const follow = fx.pull < 0.02 ? 1 : 1 - Math.exp(-dt * 14)
  fx.px += (fx.x - fx.px) * follow
  fx.py += (fx.y - fx.py) * follow
}

/**
 * The press at `now` (seconds): where it is, how far it reaches, and how hard
 * it pushes. It is strongest the instant it lands. Its strength then decays
 * and its reach shrinks with it, as the background ripple's does.
 */
export function pressAt(fx: PointerFx, now: number): { x: number; y: number; radius: number; strength: number } {
  const none = { x: 0, y: 0, radius: 0, strength: 0 }
  if (!fx.press) return none
  const age = now - fx.press.startedAt
  if (age < 0) return none
  const strength = Math.exp(-age * PRESS_DECAY)
  if (strength < 0.01) return none
  return { x: fx.press.x, y: fx.press.y, radius: PRESS_RADIUS * strength, strength }
}
