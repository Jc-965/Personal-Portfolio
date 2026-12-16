// Tuning for the sketchbook's controls, and the pure helpers that the input hook and the camera controller share.
//
// Distances are in world units, speeds in world units per second, and angles in radians. An "ease" value is the
// rate of an exponential approach in 1/seconds: a value of 10 covers about 63% of the remaining distance in 0.1 s.
import { clamp, getTerrainSample } from './terrainField.ts'
import { activeWorld, terrainGrid } from './terrainCache.ts'
import { WATER_LEVEL } from './worlds.ts'
import type { Surface } from './worldSignals.ts'
import { CAMPUS, campusFor } from './campus/gate.ts'

// Walking in explore mode.
export const WALK_SPEED = 7.6
export const RUN_SPEED = 12.4
/** How quickly the walker reaches the speed the keys ask for, and how quickly they stop. */
export const WALK_ACCELERATION = 11
export const WALK_DECELERATION = 9
/** Steering while in the air is weak, so a jump keeps most of its momentum. */
export const AIR_CONTROL = 2.4
/** Ground covered between two footfalls at a walk and at a run. */
export const WALK_STRIDE = 2.3
export const RUN_STRIDE = 3.4
/** Peak height of the head bob. One full bob spans two footfalls. */
export const HEAD_BOB_HEIGHT = 0.05
/** Upward speed at take-off. With GRAVITY it gives a hop of about 0.9 units that lasts about half a second. */
export const JUMP_SPEED = 6.5
export const GRAVITY = 24
/** Share of a jump's height that the eye follows when the visitor prefers reduced motion. */
export const REDUCED_MOTION_JUMP = 0.35
/** A jump key press still counts if the walker lands within this many milliseconds. */
export const JUMP_BUFFER_MS = 160
/** Stiffness of the critically damped spring that absorbs a landing. */
export const LANDING_SPRING = 140
/** Share of the landing speed that pushes the eye down. */
export const LANDING_DIP = 0.4
/** The walker wades where the ground is no higher than this far above the water. */
export const WADE_DEPTH = 0.05
export const WADE_SLOWDOWN = 0.55
/** How far the eye sinks while wading. */
export const WADE_SINK = 0.38
/** Radius of a tree trunk as an obstacle. It is wider than the drawn trunk to keep the lens out of the bark. */
export const TRUNK_RADIUS = 0.5
/** Eases the keyboard turn and look axes in explore mode. */
export const EXPLORE_KEY_EASE = 14
export const EXPLORE_KEY_PITCH_SPEED = 1.5
/** How closely the camera follows the walker across the ground, in height, and in aim. */
export const EXPLORE_FOLLOW = 26
export const EXPLORE_FOLLOW_HEIGHT = 13
export const EXPLORE_AIM_FOLLOW = 18
export const EXPLORE_LOOK_DISTANCE = 18
/** Largest pointer movement applied from one event. A pointer lock can report one very large first movement. */
export const MAX_LOOK_STEP = 140

// The survey camera in sculpt mode.
export const SURVEY_PAN_SPEED = 32
export const SURVEY_LIFT_SPEED = 20
export const SURVEY_KEY_PITCH_SPEED = 1
/** Eases the pan, turn, tilt, and lift keys so the camera starts and stops gently. */
export const SURVEY_KEY_EASE = 9
export const SURVEY_ZOOM_EASE = 16
export const SURVEY_FOLLOW = 28
/** Length of the eased move from one viewpoint to the next. */
export const VIEW_BLEND_SECONDS = 0.85
/** The lens stays at least this far above the ground under it. */
export const SURVEY_CLEARANCE = 1.3
export const SURVEY_CEILING = 85

// Touch gestures. Look angles are in radians per screen width or height.
export const TOUCH_EXPLORE_YAW = 4.1
export const TOUCH_EXPLORE_PITCH = 2.9
export const TOUCH_SURVEY_YAW = 4.4
export const TOUCH_SURVEY_PITCH = 2.8
/** A touch starts to paint after this wait, or once it has moved this many pixels, unless a second finger lands. */
export const TOUCH_BRUSH_DELAY_MS = 90
export const TOUCH_BRUSH_SLOP = 8

// The brush.
export const BRUSH_RADIUS_MIN = 3
export const BRUSH_RADIUS_MAX = 20
export const DEFAULT_BRUSH_RADIUS = 10

/** Seconds between two classifications of the ground for the soundscape. */
export const SURFACE_INTERVAL = 0.25
/** Shortest time between two whistles, in milliseconds. */
export const WHISTLE_INTERVAL_MS = 700

/** Keys that the frame loop reads as held. `walk` is the touch button. */
const HELD_KEYS = new Set([
  'w', 'a', 's', 'd', 'q', 'e', 'r', 'c', 'shift', 'space', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright',
])
export const isHeldKey = (name: string) => HELD_KEYS.has(name)

/** Keys that a focused range input uses itself. */
const SLIDER_KEYS = new Set(['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'home', 'end', 'pageup', 'pagedown'])

/**
 * A layout-independent name for a key. Letters and digits come from the physical key, so W A S D stay together on
 * every keyboard layout. Everything else is the lower-case `event.key`.
 */
export function keyName(event: KeyboardEvent) {
  // An autofill event can arrive without either field.
  const code = event.code ?? ''
  const key = event.key ?? ''
  if (/^Key[A-Z]$/.test(code)) return code.slice(3).toLowerCase()
  if (/^Digit\d$/.test(code)) return code.slice(5)
  if (code === 'Space' || key === ' ') return 'space'
  if (code === 'BracketLeft') return '['
  if (code === 'BracketRight') return ']'
  return key.toLowerCase()
}

/** True when the key event belongs to the focused element and the world should ignore it. */
export function keyBelongsToControl(event: KeyboardEvent, name: string) {
  const target = event.target
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true
  if (target instanceof HTMLInputElement) return target.type !== 'range' || SLIDER_KEYS.has(name)
  // Space presses a focused button or link.
  return name === 'space' && Boolean(target.closest('button, a[href], [role="button"]'))
}

export const isApplePlatform = () => /Mac|iPhone|iPad|iPod/.test(navigator.platform)

export const clampBrushRadius = (radius: number) => clamp(Math.round(radius), BRUSH_RADIUS_MIN, BRUSH_RADIUS_MAX)

/** Smootherstep: 0 to 1 with no speed and no acceleration at either end. */
export const easeInOut = (t: number) => {
  const x = clamp(t, 0, 1)
  return x * x * x * (x * (x * 6 - 15) + 10)
}

/** Fraction of the remaining distance that an exponential approach at `rate` covers in `delta` seconds. */
export const approach = (rate: number, delta: number) => 1 - Math.exp(-rate * delta)

/** Something a walker cannot pass through: a tree trunk, or a solid piece of a landmark with its own radius. */
export interface Obstacle {
  position: { x: number; z: number }
  radius?: number
}

/** A point on the ground, and how fast it moves. `resolveTrunks` edits it in place. */
export interface GroundMotion {
  x: number
  z: number
  vx: number
  vz: number
}

/**
 * Pushes a walker out of every obstacle it overlaps and removes the part of its velocity that points into the
 * obstacle, which makes it slide around a tree or a hut. An obstacle without a radius of its own is a trunk of
 * `trunkRadius`. Returns whether the walker touched one.
 */
export function resolveTrunks(body: GroundMotion, trees: readonly Obstacle[], trunkRadius = TRUNK_RADIUS) {
  let touched = false
  for (let i = 0; i < trees.length; i++) {
    const trunk = trees[i].position
    const radius = trees[i].radius ?? trunkRadius
    let dx = body.x - trunk.x
    let dz = body.z - trunk.z
    const distanceSq = dx * dx + dz * dz
    if (distanceSq >= radius * radius) continue
    let distance = Math.sqrt(distanceSq)
    if (distance < 1e-4) {
      // Dead centre has no direction. Leave the way the walker came, or along +x at rest.
      const speed = Math.hypot(body.vx, body.vz)
      dx = speed > 1e-4 ? -body.vx / speed : 1
      dz = speed > 1e-4 ? -body.vz / speed : 0
      distance = 1
    }
    const nx = dx / distance
    const nz = dz / distance
    body.x = trunk.x + nx * radius
    body.z = trunk.z + nz * radius
    const inward = body.vx * nx + body.vz * nz
    if (inward < 0) {
      body.vx -= inward * nx
      body.vz -= inward * nz
    }
    touched = true
  }
  return touched
}

// Where each biome's snow and bare rock begin, and whether its open ground is sand. The heights follow the lines
// that the terrain shader paints.
const BIOME_GROUND = [
  { snowLine: 17, rockLine: 11.5, sandy: false, shore: 'sand' },
  { snowLine: Infinity, rockLine: 6.5, sandy: true, shore: 'sand' },
  { snowLine: 4.2, rockLine: 9, sandy: false, shore: 'rock' },
] as const

/**
 * Names the ground at a world position for the soundscape. `ground` is the sculpted height there and `kind` is
 * the biome: 0 forest lake, 1 desert, 2 glacier.
 */
export function classifySurface(x: number, z: number, ground: number, kind: number): Surface {
  if (ground <= WATER_LEVEL + WADE_DEPTH) return 'water'
  // The campus knows its own pavement, lawns, and woods.
  const campus = kind === CAMPUS ? campusFor(activeWorld()) : undefined
  if (campus) return campus.surface(x, z)
  const biome = BIOME_GROUND[kind] ?? BIOME_GROUND[0]
  const sample = getTerrainSample(x, z, terrainGrid())
  // Snow settles on gentle ground above the snow line. A steep face stays bare.
  if (ground - 7 * sample.slope * sample.slope > biome.snowLine) return 'snow'
  if (sample.slope > .8 || sample.rocky > .55 || ground > biome.rockLine + 2.5) return 'rock'
  if (ground < WATER_LEVEL + .6) return biome.shore
  if (biome.sandy) return sample.meadow > .3 || sample.moisture > .62 ? 'grass' : 'sand'
  // The forest floor is where trees can grow and the meadow grass thins out.
  return sample.forest > .55 && sample.meadow < .25 ? 'forest' : 'grass'
}
