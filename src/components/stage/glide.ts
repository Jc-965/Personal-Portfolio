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
