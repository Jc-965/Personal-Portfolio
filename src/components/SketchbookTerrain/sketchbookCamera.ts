// Camera modes and their tuning. Survey orbits a fixed viewpoint above the terrain, and explore walks on it.
//
// World axes: x and z span the ground and y is up. Yaw is measured around y, with yaw 0 facing -z and positive yaw
// turning toward +x. Pitch is positive upward. Both are in radians, and distances are in world units.
import type * as THREE from "three"
import { TERRAIN_HALF_SIZE, clamp } from "./terrainField.ts"
import type { BrushMode } from "./terrainDeformation.ts"

export type SketchbookInteractionMode = 'explore' | 'sculpt'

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
  /** Height above eye level, changed with R and C. */
  elevationOffset: number
  /** False until the walker has been placed on its perch. */
  initialized: boolean
  perchIndex: number
}

export type ExplorePerch = {
  name: string
  label: string
  x: number
  z: number
}

export const SURVEY_VIEWS = [
  { name: 'ridge table', pos: [0, 18, 36], look: [0, 3, -10] },
  { name: 'creek bend', pos: [24, 10, 22], look: [-10, 3, -12] },
  { name: 'overview', pos: [0, 30, 14], look: [0, 1, -10] },
  { name: 'tree line', pos: [-26, 12, 20], look: [14, 3, -14] },
] as const

export const EXPLORE_PERCHES: ExplorePerch[] = [
  { name: 'trailhead', label: 'fern trail', x: -24, z: 30 },
  { name: 'creek', label: 'water edge', x: 12, z: 18 },
  { name: 'ridge', label: 'stone rise', x: 26, z: -6 },
  { name: 'clearing', label: 'sun pocket', x: -10, z: -24 },
]

export const DEFAULT_VIEW_INDEX = SURVEY_VIEWS.findIndex(view => view.name === 'tree line')
/**
 * Survey zoom moves the camera along the line to its look target. A zoom of 1 is the listed position, and a lower
 * zoom is farther away.
 */
export const DEFAULT_SURVEY_ZOOM = 0.6
export const SURVEY_ZOOM_MIN = 0.2
export const SURVEY_ZOOM_MAX = 2.5
/** Distance the walker keeps from the terrain edge. */
export const EXPLORE_MARGIN = 7
export const EXPLORE_EYE_HEIGHT = 2.45
/** Tallest ground step the walker climbs or drops in one frame. Steeper ground blocks the move. */
export const EXPLORE_STEP_HEIGHT = 2.2
/** Radians per pixel of mouse movement. */
export const EXPLORE_LOOK_SENSITIVITY = 0.0025
export const EXPLORE_ROTATE_SPEED = 2.2
export const EXPLORE_MOVE_SPEED = 12.4
export const EXPLORE_VERTICAL_SPEED = 8.9
export const EXPLORE_MIN_ELEVATION_OFFSET = -1.45
export const EXPLORE_MAX_ELEVATION_OFFSET = 24
export const SURVEY_LOOK_DISTANCE = 24
/** Photo view used when the scored search has no camera to work from. */
export const RECOMMENDED_CAPTURE_VIEW = {
  pos: [18, 15, 26],
  look: [-2, 4, -10],
} as const
/** Distance that sampled points and the photo camera keep from the terrain edge. */
export const RECOMMENDED_CAPTURE_MARGIN = 9

export const BRUSH_LABELS: Record<BrushMode, string> = {
  raise: 'raise',
  lower: 'dig',
  flatten: 'flatten',
  smooth: 'smooth',
  noise: 'roughen',
}

export const SURVEY_DRAG_YAW_SENSITIVITY = 0.0025
export const SURVEY_DRAG_PITCH_SENSITIVITY = 0.0025
export const SURVEY_ROTATE_SPEED = 2.05
export const clampSurveyPitch = (value: number) => clamp(value, -1.28, 1.05)

export const describeBrushStrength = (value: number) => {
  if (value < 0.18) return 'fine'
  if (value < 0.36) return 'light'
  if (value < 0.62) return 'bold'
  return 'heavy'
}

export const describeDecayAmount = (value: number) => {
  if (value < 0.16) return 'slow'
  if (value < 0.38) return 'gentle'
  if (value < 0.62) return 'steady'
  return 'quick'
}

export const clampTerrainBounds = (value: number, margin = RECOMMENDED_CAPTURE_MARGIN) => clamp(
  value,
  -TERRAIN_HALF_SIZE + margin,
  TERRAIN_HALF_SIZE - margin,
)

export const clampExplorePitch = (value: number) => clamp(value, -1.24, 0.7)
