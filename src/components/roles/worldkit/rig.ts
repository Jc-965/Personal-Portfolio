/**
 * The camera of a role world. A world describes shots: what to look at, how much of it must fit, and from which
 * side. The rig turns a shot into a camera for the rectangle at hand, so one shot frames the same subject in a
 * 4:3 row slot, beside the copy panel on a wide journey page, and above the copy on a phone.
 *
 * On a journey the shots sit at knots on the journey clock (the act's index plus its progress, 0 to the number of
 * acts). Between two knots the camera eases from one shot to the next and comes to rest at each, so a wheel
 * detent that stops the page stops the camera too. Every move is a function of the scroll and the pointer. The
 * rig has no motion of its own.
 *
 * Between a row and its journey the rig mixes the two shots, the two regions, and the two parallaxes by the
 * frame's `view`, so the camera travels from one to the other in a single move.
 */
import * as THREE from 'three'
import { smoother } from './math'
import type { IslandFrame } from '../types'

export interface Shot {
  /** The point the camera looks at. */
  at: readonly [number, number, number]
  /** World units the frame must hold around that point: across and up. */
  span: readonly [number, number]
  /** Radians around y from +z, and radians above the horizon. */
  yaw: number
  pitch: number
  /** The radius of the lamp's pool, three quarters of the larger span when unset. */
  pool?: number
}

/** A shot at a time on the journey clock. */
export interface Knot {
  t: number
  shot: Shot
}

/** The shot the rig posed for a frame: its subject, the lamp pool's radius, and the lowest point it frames. */
export interface Posed {
  target: THREE.Vector3
  pool: number
  floor: THREE.Vector3
}

/** The part of the rectangle a world may fill, as centre and size fractions, x from the left and y from the top. */
const REGION = {
  home: { x: 0.5, y: 0.5, w: 0.9, h: 0.86 },
  // The copy panel takes the right third of a wide journey page, and the stops rail its bottom edge.
  wide: { x: 0.315, y: 0.47, w: 0.535, h: 0.74 },
  // Leave room above for the stops and below for a two-row choice panel plus its callouts.
  narrow: { x: 0.5, y: 0.30, w: 0.84, h: 0.32 },
}
const mix = (a: number, b: number, t: number) => a + (b - a) * t
/** The region a world is framed in at `view`, from the row's to the journey's. */
export function regionAt(view: number, narrow: boolean) {
  const open = narrow ? REGION.narrow : REGION.wide
  return {
    x: mix(REGION.home.x, open.x, view),
    y: mix(REGION.home.y, open.y, view),
    w: mix(REGION.home.w, open.w, view),
    h: mix(REGION.home.h, open.h, view),
  }
}
/** Radians the pointer turns the camera at the rectangle's edge: around y, and up and down. */
const PARALLAX = { home: [0.16, 0.07], journey: [0.05, 0.025] } as const
/** The share of its distance the camera closes while the pointer is over a row's world. */
const LEAN = 0.035

/**
 * Creates a rig for `camera`. `home` is the row's shot and `knots` are the journey's, in clock order. The first
 * knot is usually the home shot, so the world a visitor clicked is the one the journey opens on.
 */
export function createRig(camera: THREE.PerspectiveCamera, home: Shot, knots: readonly Knot[]) {
  const target = new THREE.Vector3()
  const floor = new THREE.Vector3()
  const blended = { at: [0, 0, 0] as [number, number, number], span: [1, 1] as [number, number], yaw: 0, pitch: 0, pool: 1 }
  const poolOf = (shot: Shot) => shot.pool ?? Math.max(shot.span[0], shot.span[1]) * 0.75

  const blend = (clock: number) => {
    let k = 0
    while (k < knots.length - 2 && clock > knots[k + 1].t) k++
    const a = knots[k]
    const b = knots[Math.min(k + 1, knots.length - 1)]
    const t = smoother((clock - a.t) / Math.max(1e-6, b.t - a.t))
    for (let i = 0; i < 3; i++) blended.at[i] = mix(a.shot.at[i], b.shot.at[i], t)
    blended.span[0] = mix(a.shot.span[0], b.shot.span[0], t)
    blended.span[1] = mix(a.shot.span[1], b.shot.span[1], t)
    blended.yaw = mix(a.shot.yaw, b.shot.yaw, t)
    blended.pitch = mix(a.shot.pitch, b.shot.pitch, t)
    blended.pool = mix(poolOf(a.shot), poolOf(b.shot), t)
  }

  return {
    /** Poses the camera for `frame` at `clock` on the journey clock, which a row's frame ignores. */
    pose(frame: IslandFrame, clock: number): Posed {
      const { view } = frame
      blend(clock)
      for (let i = 0; i < 3; i++) blended.at[i] = mix(home.at[i], blended.at[i], view)
      blended.span[0] = mix(home.span[0], blended.span[0], view)
      blended.span[1] = mix(home.span[1], blended.span[1], view)
      blended.yaw = mix(home.yaw, blended.yaw, view)
      blended.pitch = mix(home.pitch, blended.pitch, view)
      blended.pool = mix(poolOf(home), blended.pool, view)
      const region = regionAt(view, frame.narrow)
      const parallax = [mix(PARALLAX.home[0], PARALLAX.journey[0], view), mix(PARALLAX.home[1], PARALLAX.journey[1], view)]
      const yaw = blended.yaw + frame.tiltX * parallax[0] + frame.dragYaw
      const pitch = Math.min(1.5, Math.max(-0.2, blended.pitch + frame.tiltY * parallax[1]))
      // The distance at which the span fits the region both ways.
      const tan = Math.tan((camera.fov * Math.PI) / 360)
      const fit = Math.max(blended.span[1] / (region.h * 2 * tan), blended.span[0] / (region.w * frame.aspect * 2 * tan))
      const distance = fit * (1 - LEAN * frame.hover)
      target.set(blended.at[0], blended.at[1], blended.at[2])
      camera.aspect = frame.aspect
      camera.position.set(
        target.x + Math.sin(yaw) * Math.cos(pitch) * distance,
        target.y + Math.sin(pitch) * distance,
        target.z + Math.cos(yaw) * Math.cos(pitch) * distance,
      )
      camera.lookAt(target)
      camera.near = Math.max(0.02, distance * 0.05)
      camera.far = distance * 6 + 20
      camera.updateProjectionMatrix()
      // A lens shift moves the subject to the region's centre. It moves the frustum, so perspective is unchanged.
      camera.projectionMatrix.elements[8] = -(region.x - 0.5) * 2
      camera.projectionMatrix.elements[9] = (region.y - 0.5) * 2
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
      camera.updateMatrixWorld()
      floor.setFromMatrixColumn(camera.matrixWorld, 1).multiplyScalar(-blended.span[1] / 2).add(target)
      return { target, pool: blended.pool, floor }
    },
  }
}
