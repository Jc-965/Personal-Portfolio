/** Maths the chapter scenes share. */
import * as THREE from 'three'

export const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
/** 0 below `a`, 1 above `b`, linear between. The `ramp` in stage/timeline.ts is the smoothstep of this. */
export const ramp = (t: number, a: number, b: number) => clamp01((t - a) / Math.max(1e-9, b - a))
/** Quintic smoothstep of a 0 to 1 value, with zero velocity and acceleration at both ends. */
export const smoother = (t: number) => {
  const x = clamp01(t)
  return x * x * x * (x * (x * 6 - 15) + 10)
}
/** Eases `from` toward `to` with time constant `tc` seconds, landing on it once within 1e-4. */
export const ease = (from: number, to: number, dt: number, tc: number) => (Math.abs(to - from) < 1e-4 ? to : from + (to - from) * (1 - Math.exp(-dt / tc)))

/** A small seeded generator returning floats in [0, 1). The same seed gives the same sequence on every visit. */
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

/** Points `camera` straight down -z from `dist` so world (0, targetY) sits at `focusX` of the frame's width. */
export function aimCamera(camera: THREE.PerspectiveCamera, dist: number, targetY: number, aspect: number, focusX: number) {
  const visibleH = 2 * dist * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
  const offset = (0.5 - focusX) * visibleH * aspect
  camera.position.set(offset, targetY, dist)
  camera.lookAt(offset, targetY, 0)
}
