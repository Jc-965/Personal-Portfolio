/**
 * Scalar helpers every role world shares: clamps, ramps, eases, and a seeded generator. This module imports
 * nothing.
 */

export const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
/** 0 below `a`, 1 above `b`, linear between. */
export const ramp = (t: number, a: number, b: number) => clamp01((t - a) / Math.max(1e-9, b - a))
/** Cubic smoothstep of a 0 to 1 value. */
export const smooth = (t: number) => {
  const x = clamp01(t)
  return x * x * (3 - 2 * x)
}
/** Quintic smoothstep of a 0 to 1 value, with zero velocity and acceleration at both ends. */
export const smoother = (t: number) => {
  const x = clamp01(t)
  return x * x * x * (x * (x * 6 - 15) + 10)
}
/** A ramp from `a` to `b` shaped by the quintic ease. */
export const glide = (t: number, a: number, b: number) => smoother(ramp(t, a, b))
/** Decelerating ease: fast at the start, settled at the end. */
export const easeOut = (t: number) => 1 - Math.pow(1 - clamp01(t), 3)
/** An ease that overshoots its end by about 10% before settling, for a part that seats with a click. */
export const seat = (t: number) => {
  const x = clamp01(t)
  const c = 1.70158
  return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2)
}
/** Eases `from` toward `to` with time constant `tc` seconds, landing on it once within 1e-4. */
export const approach = (from: number, to: number, dt: number, tc: number) => (Math.abs(to - from) < 1e-4 ? to : from + (to - from) * (1 - Math.exp(-dt / tc)))

/** A small seeded generator returning floats in [0, 1), so a world is the same on every visit. */
export function mulberry32(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** An sRGB hex colour as linear-light components, the space every world shader computes in. */
export function linear(hex: string): [number, number, number] {
  const value = parseInt(hex.replace('#', ''), 16)
  const channel = (c: number) => {
    const s = c / 255
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
  }
  return [channel((value >> 16) & 255), channel((value >> 8) & 255), channel(value & 255)]
}
