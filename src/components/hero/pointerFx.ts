/**
 * Pure state for the pointer effects on the hero canvas. The glyph field is
 * pulled toward the pointer, and a press pushes the glyphs around it outward
 * and lets them settle, like the click ripple on the page background's grid.
 * The pine in the scene brightens while the pointer is over it.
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
  /** Camera offset in fractions of a half-screen, relative to the centre. */
  lookX: number
  lookY: number
  /**
   * Strength of the pull, eased toward `targetPull`. The target is 1 while a
   * fine pointer is on the page and the hero is in view, and 0 otherwise.
   */
  pull: number
  targetPull: number
  /**
   * How far the pine has brightened, eased toward `targetGlow`. The target is
   * 1 while the pointer is over the pine and 0 otherwise.
   */
  glow: number
  targetGlow: number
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
/** Ease rate of the pine's glow per second. It covers most of the change in a quarter of a second. */
export const GLOW_RATE = 9

export function createPointerFx(): PointerFx {
  return { x: 0, y: 0, px: 0, py: 0, lookX: 0, lookY: 0, pull: 0, targetPull: 0, glow: 0, targetGlow: 0, press: null }
}

/**
 * Seconds of motion to apply in the frame at `now`. `last` is the time of the previous paint, or 0 when the motion
 * starts from rest. Both are in milliseconds. Slow frames count in full, so a pan takes as long on a slow GPU as on
 * a fast one and the slow GPU paints fewer frames for it.
 */
export function frameStep(last: number, now: number): number {
  return last ? (now - last) / 1000 : 1 / 60
}

/**
 * Eases the pull in or out and moves its centre toward the pointer. `dt` is
 * seconds since the last frame. While the pull is off the centre snaps to the
 * pointer, so the pull never sweeps in from where the pointer last left.
 */
export function easePull(fx: PointerFx, dt: number): void {
  const ease = 1 - Math.exp(-dt * 6)
  const follow = fx.pull < 0.02 ? 1 : 1 - Math.exp(-dt * 14)
  fx.pull += (fx.targetPull - fx.pull) * ease
  if (Math.abs(fx.pull - fx.targetPull) < 0.002) fx.pull = fx.targetPull
  fx.px += (fx.x - fx.px) * follow
  fx.py += (fx.y - fx.py) * follow
}

/** Eases the pine's glow toward its target. `dt` is seconds since the last frame. Returns true while it still has to move. */
export function easeGlow(fx: PointerFx, dt: number): boolean {
  fx.glow += (fx.targetGlow - fx.glow) * (1 - Math.exp(-dt * GLOW_RATE))
  if (Math.abs(fx.glow - fx.targetGlow) < 0.01) fx.glow = fx.targetGlow
  return fx.glow !== fx.targetGlow
}

/** The landscape follows more slowly than the ink. Return true only for a changed view. */
export function easeLook(fx: PointerFx, dt: number, width: number, height: number): boolean {
  const x = fx.targetPull ? 2 * fx.x / width - 1 : 0
  const y = fx.targetPull ? 2 * fx.y / height - 1 : 0
  const dx = x - fx.lookX
  const dy = y - fx.lookY
  if (!dx && !dy) return false
  const ease = 1 - Math.exp(-dt * 5)
  fx.lookX = Math.abs(dx) < .002 ? x : fx.lookX + dx * ease
  fx.lookY = Math.abs(dy) < .002 ? y : fx.lookY + dy * ease
  return true
}

export function pullMoving(fx: PointerFx): boolean {
  return fx.pull !== fx.targetPull ||
    (fx.pull > 0 && (Math.abs(fx.x - fx.px) > .35 || Math.abs(fx.y - fx.py) > .35))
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
