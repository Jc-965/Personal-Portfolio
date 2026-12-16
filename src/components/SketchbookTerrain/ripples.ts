// Rings on the water where something touched it: a skipped stone, a paddle, a paper boat, a fish.
//
// The water material draws a small fixed set of rings from the uniforms here. Any system starts one with `ripple`.
import * as THREE from 'three'
import { look } from './look.ts'

/** The most rings the water draws at once. A new ring replaces the oldest. */
export const RIPPLE_SLOTS = 6
/** Seconds until a ring has faded out. The water shader fades each ring over the same time. */
const RIPPLE_SECONDS = 2.6

/** Uniforms for the water material. Each ring is x, z, the time it began, and its strength from 0 to 1. */
export const rippleUniforms = {
  uRipples: { value: Array.from({ length: RIPPLE_SLOTS }, () => new THREE.Vector4(0, 0, -100, 0)) },
  /** 1 while a ring is young enough to draw. At 0 the shader skips the rings. */
  uRippleLive: { value: 0 },
}
let next = 0
let liveUntil = 0

/** Start a ring at a point on the water. `strength` runs from 0 for a faint ring to 1 for a full splash. */
export function ripple(x: number, z: number, strength = 1) {
  const time = look().uniforms.uTime.value as number
  rippleUniforms.uRipples.value[next].set(x, z, time, strength)
  next = (next + 1) % RIPPLE_SLOTS
  liveUntil = time + RIPPLE_SECONDS
  rippleUniforms.uRippleLive.value = 1
}

/** Switch the rings off once the last one has faded. The water calls it every frame with the shared clock. */
export function settleRipples(time: number) {
  if (rippleUniforms.uRippleLive.value && time > liveUntil) rippleUniforms.uRippleLive.value = 0
}

/** Forget every ring. The clock starts again with each world, so rings from the last one must not carry over. */
export function clearRipples() {
  for (const ring of rippleUniforms.uRipples.value) ring.set(0, 0, -100, 0)
  rippleUniforms.uRippleLive.value = 0
  liveUntil = 0
}
