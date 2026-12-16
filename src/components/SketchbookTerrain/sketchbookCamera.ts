// Camera modes and their tuning. Survey pans and zooms above the terrain. Explore follows it on foot.
//
// World axes: x and z span the ground and y is up. Yaw is measured around y, with yaw 0 facing -z and positive yaw
// turning toward +x. Pitch is positive upward. Both are in radians, and distances are in world units.
import type * as THREE from "three"
import { WALK_HALF_SIZE, clamp } from "./terrainField.ts"

export type SketchbookInteractionMode = 'explore' | 'sculpt' | 'ridge'

/** Terrain height at a world position, including what the visitor has sculpted. */
export type TerrainHeightSampler = (x: number, z: number) => number
/** Replaces the interactive camera for a few frames while a photo is taken. */
export type CameraOverride = {
  position: THREE.Vector3
  lookAt: THREE.Vector3
}

/** The walker in explore mode. The camera controller owns it and the input handlers turn it. */
export type ExploreState = {
  x: number
  z: number
  yaw: number
  pitch: number
  /** Extra height above eye level. Walk ridge starts the walker raised, and the offset decays as they move. */
  elevationOffset: number
  perchIndex: number
}

// Angles are in degrees in the list of compositions. Distance sets the zoom pivot.
export function frameView(x: number, y: number, z: number, heading: number, tilt: number, distance: number) {
  const yaw = heading * Math.PI / 180
  const pitch = tilt * Math.PI / 180
  const reach = distance * Math.cos(pitch)
  return {
    pos: [x, y, z],
    look: [x + Math.sin(yaw) * reach, y + Math.sin(pitch) * distance, z - Math.cos(yaw) * reach],
  } as const
}

// The survey views and the walking start spots of the current world. Both lists start with the fixed entries
// below. prepareTerrain in terrainCache.ts refills them in place from the layout of each world it bakes, so a
// module that imported a list always reads the current world. The first view is the opening shot.
export const SURVEY_VIEWS = [
  { name: 'tree line', ...frameView(-28, 21, 32, 49, -16, 40) },
  { name: 'ridge table', ...frameView(24, 13, 6, -68, -14, 26) },
  { name: 'creek bend', ...frameView(5, 15, 20, -7, -16, 24) },
  { name: 'overview', ...frameView(0, 48, 30, 0, -53, 55) },
]

// Every perch of a prepared world stands a few steps in front of a landmark, with dry ground between the two.
// Headings and tilts are in degrees.
export const EXPLORE_PERCHES = [
  { label: 'fern trail', x: -23, z: 21, heading: 47, tilt: -6 },
  { label: 'water edge', x: 3, z: 6, heading: -28, tilt: -3 },
  { label: 'stone rise', x: 26, z: 8, heading: -66, tilt: -7 },
  { label: 'sun pocket', x: -3, z: 19, heading: 32, tilt: -4 },
]

export function createExploreState(perchIndex = 0): ExploreState {
  const { x, z, heading, tilt } = EXPLORE_PERCHES[perchIndex]
  return { x, z, yaw: heading * Math.PI / 180, pitch: tilt * Math.PI / 180, elevationOffset: 0, perchIndex }
}

/**
 * Survey zoom moves the camera along the line to its look target. A zoom of 1 is the listed position, and a lower
 * zoom is farther away.
 */
export const DEFAULT_SURVEY_ZOOM = 1
export const SURVEY_ZOOM_MIN = 0.5
export const SURVEY_ZOOM_MAX = 2.5

export const clampZoom = (zoom: number) => clamp(zoom, SURVEY_ZOOM_MIN, SURVEY_ZOOM_MAX)

// A trackpad sends many fractional deltas. Equal distances should have the same
// effect at any event rate, and reversing the gesture should return to the start.
export function wheelZoom(zoom: number, delta: number, mode: number, pinch: boolean) {
  const pixels = delta * (mode === 1 ? 16 : mode === 2 ? 420 : 1)
  const step = clamp(pixels * (pinch ? .01 : .0023), -.4, .4)
  return clampZoom(zoom * Math.exp(-step))
}

/** Distance the walker keeps from the edge of the walkable land. */
export const EXPLORE_MARGIN = 7
export const EXPLORE_EYE_HEIGHT = 2.45
/** Tallest ground step the walker climbs or drops in one frame. Steeper ground blocks the move. */
export const EXPLORE_STEP_HEIGHT = 2.2
/** Radians per pixel of mouse movement. */
export const EXPLORE_LOOK_SENSITIVITY = 0.0025
export const EXPLORE_ROTATE_SPEED = 2.2
export const SURVEY_LOOK_DISTANCE = 24

export const SURVEY_DRAG_YAW_SENSITIVITY = 0.0025
export const SURVEY_DRAG_PITCH_SENSITIVITY = 0.0025
export const SURVEY_ROTATE_SPEED = 2.05
export const clampSurveyPitch = (value: number) => clamp(value, -1.28, 1.05)

/** Keep one coordinate inside the walkable land, which reaches past the sculpted square on every side. */
export const clampTerrainBounds = (value: number, margin = EXPLORE_MARGIN) => clamp(
  value,
  -WALK_HALF_SIZE + margin,
  WALK_HALF_SIZE - margin,
)

export const clampExplorePitch = (value: number) => clamp(value, -1.24, 0.7)
