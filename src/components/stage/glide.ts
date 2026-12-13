/**
 * Critically damped follow for rendered progress. A stage draws this value instead of raw scroll progress, so a
 * jerky wheel or a fling still produces gliding motion. It never overshoots, which keeps act boundaries monotonic.
 */
export interface Glide {
  value: number
  velocity: number
}

/**
 * Time constant of the follow, in seconds. Long enough that every move eases in and out instead of snapping to the
 * wheel, and short enough that the centrepiece settles within about a second of the scroll stopping.
 */
export const GLIDE_TIME = 0.3

/**
 * Advances the follow by `dt` seconds toward `target`. The decay factor is a cubic approximation of the
 * exponential that stays between 0 and 1 for any dt, so a long frame cannot diverge.
 */
export function glideStep(state: Glide, target: number, dt: number, timeConstant = GLIDE_TIME): Glide {
  const omega = 2 / timeConstant
  const x = omega * dt
  const decay = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x)
  const change = state.value - target
  const temp = (state.velocity + omega * change) * dt
  const velocity = (state.velocity - omega * temp) * decay
  const value = target + (change + temp) * decay
  // A step that would cross the target lands on it at rest, since a long frame or a fast approach can carry it past.
  if ((target - state.value) * (target - value) < 0) return { value: target, velocity: 0 }
  return { value, velocity }
}

/**
 * Progress within END_REACH of either end follows the scroll on the shorter END_GLIDE_TIME (seconds), so the pose
 * settles before the stage unpins. At 0.06 s a wheel flick of 2500 px/s leaves the glide about half a frame behind
 * the scroll, so the close dissolve finishes while the stage is still pinned.
 */
export const END_REACH = 0.12
export const END_GLIDE_TIME = 0.06

/**
 * Advances the rendered progress toward the scroll's progress `target` by `dt` seconds. The follow decays toward the
 * target without reaching it, so it lands on the target, at rest, once within 1e-4 and slower than 1e-3 per second.
 */
export function glideToward(state: Glide, target: number, dt: number): Glide {
  const atEnd = target > 1 - END_REACH || target < END_REACH
  const next = glideStep(state, target, dt, atEnd ? END_GLIDE_TIME : GLIDE_TIME)
  return Math.abs(next.value - target) < 1e-4 && Math.abs(next.velocity) < 1e-3 ? { value: target, velocity: 0 } : next
}
