/** Helpers the chapter scenes share besides the scalar ramps and eases in stage/timeline.ts: a seeded generator and the camera aim. */
import * as THREE from 'three'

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
