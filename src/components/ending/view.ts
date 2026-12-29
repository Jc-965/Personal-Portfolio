/**
 * The ending's camera and light, as pure functions of its scroll. The page closes in the hero's world, on the far
 * side of the arch: the camera stands over the water and looks at the sun, which the scroll raises.
 */
// The extension keeps this pure module runnable under Node's test runner.
import { CAMERA, LOOK_PAN, RIG, gateway, smoothstep } from '../hero/world.ts'

/** The scene shader's progress as the ending enters the viewport, with the sun still down, and once it fills it. */
const LIGHT = { from: 0.36, to: 0.8 } as const
/** The camera's z at each end of the scroll. It ends past the arch and past the first pair of way markers, at z = 26. */
const DOLLY = { from: 22, to: 27 } as const
/** Where the view looks on a wide screen: the sun this far right of centre, as a share of the screen's half-width. */
const SUN_RIGHT = 0.46
/** How far a wide screen lowers the horizon, in half-screens, so the sun sits near the middle of the height. */
const HORIZON_DROP = 0.34
/** The top of the lettering on a narrow screen, just under the sun, in half-screens above the centre. */
export const NARROW_CEILING = 0.24

export interface EndingView {
  camera: { x: number; y: number; z: number; tilt: number }
  /** The shader's scroll progress, which raises the sun and draws the star chart. */
  light: number
  /** Added to the pointer's pan so the sun stands clear of the copy. In the units of uLook. */
  look: [number, number]
}

/** How far the ending has scrolled into view: 0 as its top edge enters at the bottom, 1 once it fills the viewport. */
export function endingProgress(scrollY: number, top: number, height: number, viewportHeight: number): number {
  const t = (scrollY + viewportHeight - top) / Math.max(1, height)
  return Math.min(1, Math.max(0, t))
}

export function endingView(progress: number, aspect: number, narrow: boolean): EndingView {
  const gate = gateway(aspect, narrow)
  const eased = smoothstep(progress)
  return {
    camera: { x: gate.x, y: gate.y, z: DOLLY.from + (DOLLY.to - DOLLY.from) * eased, tilt: (narrow ? RIG.narrow : RIG.wide).tilt },
    light: LIGHT.from + (LIGHT.to - LIGHT.from) * eased,
    look: narrow ? [0, 0] : [(-SUN_RIGHT * aspect) / LOOK_PAN.x, HORIZON_DROP / LOOK_PAN.y],
  }
}

/**
 * Where the lettering is seen from. nameSlab places it for the hero's opening camera, so the eye is that camera,
 * shifted to cancel the view's own pan. The pointer's pan still moves the lettering with the scene.
 */
export function endingNameEye(slabZ: number, look: readonly [number, number]): [number, number, number] {
  const reach = (slabZ - CAMERA.startZ) / CAMERA.focal
  return [-look[0] * LOOK_PAN.x * reach, CAMERA.y - look[1] * LOOK_PAN.y * reach, CAMERA.startZ]
}
