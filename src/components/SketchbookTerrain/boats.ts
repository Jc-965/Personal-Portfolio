// The canoes of a world and how one moves on the water while the visitor paddles it.
//
// Angles are in radians and measured like the walker's yaw: 0 faces -z and a positive angle turns toward +x.
// Speeds are in world units per second.
import { approach } from './controls.ts'
import { ripple } from './ripples.ts'
import { EXPLORE_MARGIN, clampTerrainBounds, type TerrainHeightSampler } from './sketchbookCamera.ts'
import { clamp } from './terrainField.ts'
import { cue } from './worldSignals.ts'
import { WATER_LEVEL } from './worlds.ts'

export interface Boat {
  x: number
  z: number
  heading: number
  /** Speed along the heading. It is negative while the boat backs up. */
  speed: number
  /** Turn rate that the steering keys ask for, eased. */
  steer: number
  /** Lean to one side in radians, from turning. */
  roll: number
  /** True while the boat lies on the shore. Boarding it floats it. */
  beached: boolean
  /** Progress of the paddle stroke from 0 to 1. At 0 the paddle rests across the boat. */
  stroke: number
  /** The side the paddle works on: 1 for the right and -1 for the left. */
  side: number
  /** Goes up whenever the boat moves, so its mesh is rewritten only then. */
  revision: number
}

/** Every boat of the active world. Canoe.tsx fills the list when the world mounts. */
export const boats: Boat[] = []

export const createBoat = (x: number, z: number, heading: number, beached: boolean): Boat =>
  ({ x, z, heading, speed: 0, steer: 0, roll: 0, beached, stroke: 0, side: 1, revision: 0 })

const PADDLE_SPEED = 5.6
const BACK_SPEED = 2.4
/** How quickly the boat reaches the speed of the strokes, and how quickly it loses way when they stop. */
const PADDLE_RESPONSE = 1.3
const GLIDE_DRAG = .45
/** Turn rate of the steering keys, and of the bow coming round to where the visitor looks. */
const STEER_RATE = 1
const GAZE_RATE = 1.1
/** Water the hull needs under its middle, and the little that the leading end needs to nose up to a bank. */
const DRAFT = .3
const BOW_DRAFT = .08
/** How far ahead of the middle the leading end is checked. */
const BOW_REACH = 1.5
const STROKES_PER_SECOND = .85
/** The point of a stroke where the blade enters the water. */
export const STROKE_CATCH = .18

const wrap = (angle: number) => angle - Math.PI * 2 * Math.round(angle / (Math.PI * 2))

/** Whether the boat floats with its middle at a point while it travels along `heading`. */
function floats(bed: TerrainHeightSampler, x: number, z: number, heading: number, way: number) {
  if (clampTerrainBounds(x, EXPLORE_MARGIN) !== x || clampTerrainBounds(z, EXPLORE_MARGIN) !== z) return false
  if (bed(x, z) > WATER_LEVEL - DRAFT) return false
  const reach = BOW_REACH * way
  return bed(x + Math.sin(heading) * reach, z - Math.cos(heading) * reach) <= WATER_LEVEL - BOW_DRAFT
}

/**
 * Move a boat for one frame. `thrust` is 1 to paddle forward and -1 to back up, `steer` is 1 to turn right and
 * -1 to turn left, and `lookYaw` is where the visitor looks. `bed` is the ground under the water, which the
 * boat cannot cross where it is shallow. Returns the turn that the steering made, so the camera can turn with
 * the boat.
 */
export function stepCanoe(boat: Boat, thrust: number, steer: number, lookYaw: number, delta: number,
  bed: TerrainHeightSampler) {
  const wish = thrust > 0 ? PADDLE_SPEED : thrust < 0 ? -BACK_SPEED : 0
  boat.speed += (wish - boat.speed) * approach(thrust ? PADDLE_RESPONSE : GLIDE_DRAG, delta)
  if (!thrust && Math.abs(boat.speed) < .03) boat.speed = 0
  boat.steer += (steer * STEER_RATE - boat.steer) * approach(3.5, delta)
  if (!steer && Math.abs(boat.steer) < .002) boat.steer = 0

  // Paddling forward brings the bow round to where the visitor looks. The steering keys turn the boat directly.
  const gaze = thrust > 0 ? clamp(wrap(lookYaw - boat.heading), -1, 1) * GAZE_RATE : 0
  const turned = boat.steer * delta
  boat.heading = wrap(boat.heading + turned + gaze * delta)

  if (boat.speed !== 0) {
    const way = Math.sign(boat.speed)
    const dx = Math.sin(boat.heading) * boat.speed * delta
    const dz = -Math.cos(boat.heading) * boat.speed * delta
    if (floats(bed, boat.x + dx, boat.z + dz, boat.heading, way)) {
      boat.x += dx
      boat.z += dz
    } else if (floats(bed, boat.x + dx, boat.z, boat.heading, way)) {
      // The way ahead is too shallow. Slide along the bank on whichever axis is still clear.
      boat.x += dx
      boat.speed *= 1 - 2 * delta
    } else if (floats(bed, boat.x, boat.z + dz, boat.heading, way)) {
      boat.z += dz
      boat.speed *= 1 - 2 * delta
    } else {
      if (Math.abs(boat.speed) > 1.4) cue('hull', boat.x, WATER_LEVEL, boat.z, Math.min(1, Math.abs(boat.speed) / 4))
      boat.speed = 0
    }
  }

  // One stroke after another while the visitor paddles or steers. A turn is paddled on the outside of the bend.
  const working = thrust !== 0 || steer !== 0
  if (working || boat.stroke > 0) {
    if (boat.stroke === 0) boat.side = steer ? -Math.sign(steer) : -boat.side
    const before = boat.stroke
    boat.stroke += delta * STROKES_PER_SECOND
    if (before < STROKE_CATCH && boat.stroke >= STROKE_CATCH) {
      const bladeX = boat.x + Math.cos(boat.heading) * boat.side * .8 + Math.sin(boat.heading) * .5
      const bladeZ = boat.z + Math.sin(boat.heading) * boat.side * .8 - Math.cos(boat.heading) * .5
      cue('paddle', bladeX, WATER_LEVEL, bladeZ, thrust ? 1 : .7)
      ripple(bladeX, bladeZ, .45)
    }
    if (boat.stroke >= 1) boat.stroke = 0
  }

  boat.roll += (-boat.steer * .1 - gaze * .05 - boat.roll) * approach(4, delta)
  boat.revision++
  return turned
}

/**
 * Float a beached boat on the nearest water that is deep enough, looking along its heading first. Returns false,
 * and leaves the boat on the shore, when there is none within fourteen units.
 */
export function launch(boat: Boat, bed: TerrainHeightSampler) {
  for (let turn = 0; turn < 16; turn++) {
    // Try the heading, then a fan that widens to both sides of it.
    const bearing = boat.heading + Math.ceil(turn / 2) * (turn % 2 ? 1 : -1) * Math.PI / 8
    for (let reach = 1.5; reach <= 14; reach += .5) {
      const x = boat.x + Math.sin(bearing) * reach, z = boat.z - Math.cos(bearing) * reach
      if (!floats(bed, x, z, bearing, 1)) continue
      boat.x = x
      boat.z = z
      boat.heading = wrap(bearing)
      boat.beached = false
      boat.revision++
      return true
    }
  }
  return false
}

/**
 * Find where the visitor stands after stepping out of a boat: the nearest dry ground within a few steps, with a
 * preference for the side they look toward. `ground` is the height a walker stands at, so a jetty counts as dry.
 * Without dry ground in reach the visitor steps out where the boat is, and wades.
 */
export function landing(boat: Boat, lookYaw: number, ground: TerrainHeightSampler, out: { x: number; z: number }) {
  let best = Infinity
  out.x = boat.x
  out.z = boat.z
  for (let reach = 1.7; reach <= 4.6; reach += .72) {
    for (let k = 0; k < 16; k++) {
      const bearing = k * Math.PI / 8
      const x = boat.x + Math.sin(bearing) * reach, z = boat.z - Math.cos(bearing) * reach
      const height = ground(x, z)
      if (height < WATER_LEVEL + .1 || height > WATER_LEVEL + 1.8) continue
      if (clampTerrainBounds(x, EXPLORE_MARGIN) !== x || clampTerrainBounds(z, EXPLORE_MARGIN) !== z) continue
      const score = reach + (1 - Math.cos(bearing - lookYaw)) * 1.2
      if (score >= best) continue
      best = score
      out.x = x
      out.z = z
    }
  }
  return best < Infinity
}
