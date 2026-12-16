// Puts the campus together for the scene: one geometry for everything that stands up, one for the surfaces laid on
// the ground, the list of things a walker cannot pass through, and the mask that says where the brush can sculpt.
import type * as THREE from 'three'
import { atmosphereFor } from '../atmosphere.ts'
import type { Obstacle } from '../controls.ts'
import { sunlightAt } from '../population.ts'
import { activeWorld, groundHeight, worldLayout } from '../terrainCache.ts'
import { DEFORM_SIZE } from '../terrainDeformation.ts'
import { TERRAIN_HALF_SIZE as HALF, TERRAIN_WORLD_SIZE, WALK_HALF_SIZE } from '../terrainField.ts'
import type { World } from '../worlds.ts'
import { hangDoors, raiseBuildings } from './buildings.ts'
import { FENCE_PAINTS, furnish, type Furniture } from './furniture.ts'
import { layGround } from './groundwork.ts'
import { Sheet } from './model.ts'
import { cellAt, type Plan } from './plan.ts'
import { snowbound } from './season.ts'

export interface CampusParts {
  /** Buildings and furniture, which write depth and take ink lines. */
  solid: THREE.BufferGeometry
  /** Streets, paths, courts, and the other surfaces that lie on the land. */
  ground: THREE.BufferGeometry
  furniture: Furniture
  /** The Fence's coat of paint, as an index into FENCE_PAINTS. */
  paint: number
  triangles: number
}

/** The coat of paint that the Fence wears when a seed's world opens. */
export const fencePaint = (seed: number) => (Math.imul(seed | 0, 0x9e3779b1) >>> 8) % FENCE_PAINTS.length

/** Side of the raster of shadow heights, in cells. */
const SHADOW_CELLS = 400

/**
 * How much direct sun reaches a point, from 0 to 1, with every building and the ground casting.
 *
 * The answer comes from a raster of shadow heights: for every cell, the height below which a point is in shadow.
 * A cell's shadow height is the taller of the roof or ground at the cell and the shadow height of the cell one
 * step toward the sun, lowered by what the sun's ray climbs over that step. The raster is therefore filled in one
 * pass that starts on the side the sun is on, and a vertex costs two lookups.
 */
function sunTracer(plan: Plan, world: World) {
  const [sx, sy, sz] = atmosphereFor(world).sun
  const flat = Math.hypot(sx, sz)
  if (sy <= 0 || flat < 1e-6) return () => (sy > 0 ? 1 : 0)
  const dx = sx / flat, dz = sz / flat, rise = sy / flat
  const size = SHADOW_CELLS, reach = plan.solid.reach, cell = reach * 2 / size
  const shadow = new Float32Array(size * size)
  // The pass runs along the axis that the sun is more nearly on. `u` counts cells along it and `v` across it.
  const alongX = Math.abs(dx) >= Math.abs(dz)
  const lead = alongX ? dx : dz, drift = (alongX ? dz : dx) / Math.abs(lead)
  const drop = rise * cell / Math.abs(lead)
  const index = (u: number, v: number) => (alongX ? v * size + u : u * size + v)
  for (let k = 0; k < size; k++) {
    const u = lead > 0 ? size - 1 - k : k
    const toward = u + Math.sign(lead)
    for (let v = 0; v < size; v++) {
      const x = ((alongX ? u : v) + .5) * cell - reach, z = ((alongX ? v : u) + .5) * cell - reach
      let height = Math.max(plan.roofAt(x, z), groundHeight(x, z))
      if (toward >= 0 && toward < size) {
        const from = v + drift, low = Math.floor(from), share = from - low
        if (low >= 0 && low + 1 < size) {
          height = Math.max(height, shadow[index(toward, low)] * (1 - share) + shadow[index(toward, low + 1)] * share - drop)
        }
      }
      shadow[index(u, v)] = height
    }
  }
  const heightAt = (x: number, z: number) => {
    const col = Math.floor((x + reach) / cell), row = Math.floor((z + reach) / cell)
    return col < 0 || row < 0 || col >= size || row >= size ? -Infinity : shadow[row * size + col]
  }
  // A vertex asks a short step toward the sun, so a wall that faces the sun is not shaded by its own building.
  const step = cell * 1.6
  return (x: number, y: number, z: number) => {
    const over = heightAt(x + dx * step, z + dz * step) - (y + rise * step + .12)
    const block = Math.min(1, Math.max(0, over / .5))
    return 1 - block * block * (3 - 2 * block)
  }
}

let built: { world: World; isMobile: boolean; parts: CampusParts } | undefined

/**
 * The campus built for the active world. The scene and the walker's obstacles both read it, so it is built once
 * per world and kept until another world replaces it. A phone builds the square and a short way around it, and a
 * desktop the whole walkable land.
 */
export function campusParts(plan: Plan, isMobile: boolean): CampusParts {
  const world = activeWorld()
  if (built?.world === world && built.isMobile === isMobile) return built.parts
  const started = performance.now()
  const reach = isMobile ? HALF + 24 : WALK_HALF_SIZE + 22
  const paint = fencePaint(world.seed)
  const solid = new Sheet()
  raiseBuildings(solid, plan, reach)
  hangDoors(solid, plan)
  const furniture = furnish(solid, plan, isMobile ? HALF : WALK_HALF_SIZE, paint, worldLayout().sites)
  const ground = new Sheet()
  layGround(ground, plan, groundHeight, reach, snowbound(world))
  const tracer = sunTracer(plan, world)
  const parts: CampusParts = {
    solid: solid.build(tracer),
    // A surface on the ground takes the sunlight that was baked for the ground under it.
    ground: ground.build((x, _y, z) => sunlightAt(x, z)),
    furniture,
    paint,
    triangles: solid.triangles + ground.triangles,
  }
  performance.measure('campus:assemble', { start: started, end: performance.now() })
  built = { world, isMobile, parts }
  return parts
}

/** Free the built campus when its scene goes away. */
export function releaseCampus(parts: CampusParts) {
  parts.solid.dispose()
  parts.ground.dispose()
  if (built?.parts === parts) built = undefined
}

/** Radius of the discs that stand in for a wall, and the distance between two of them. */
const WALL_DISC = .7
const WALL_STEP = .8

/**
 * Everything of the campus that a walker cannot pass through: a chain of discs along every wall in the walkable
 * land, and the solid pieces of the furniture.
 */
export function campusObstacles(plan: Plan, furniture: Furniture): Obstacle[] {
  const obstacles: Obstacle[] = furniture.solid.map(({ x, z, radius }) => ({ position: { x, z }, radius }))
  for (const block of plan.blocks) {
    if (Math.max(Math.abs(block.x), Math.abs(block.z)) - block.radius > WALK_HALF_SIZE) continue
    for (const ring of block.rings) {
      for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
        const ex = ring[i] - ring[j], ez = ring[i + 1] - ring[j + 1]
        const length = Math.hypot(ex, ez)
        if (length < 1e-3) continue
        // The discs sit a little inside the wall, so a walker stops just short of it.
        const inward = block.rings[0] === ring ? -1 : 1
        const ox = ez / length * .3 * inward, oz = -ex / length * .3 * inward
        const count = Math.max(1, Math.ceil(length / WALL_STEP))
        for (let k = 0; k <= count; k++) {
          obstacles.push({ position: { x: ring[j] + ex * k / count + ox, z: ring[j + 1] + ez * k / count + oz }, radius: WALL_DISC })
        }
      }
    }
  }
  return obstacles
}

/**
 * Where the brush can move the ground, per cell of the sculpted layer: 1 on a lawn and 0 under and beside
 * buildings, streets, paths, and courts. The edge between the two is feathered over one cell.
 */
export function sculptMask(plan: Plan) {
  const size = DEFORM_SIZE
  const hard = new Float32Array(size * size)
  const lawnAt = (x: number, z: number) => {
    const kind = cellAt(plan.lawn, x, z)
    return kind !== 0 && kind !== 2 && !cellAt(plan.paved, x, z) && plan.roofAt(x, z) === -Infinity
  }
  for (let row = 0; row < size; row++) {
    // Rows of the sculpted layer run from +z to -z, as terrainDeformation.ts lays them out.
    const z = HALF - (row + .5) / size * TERRAIN_WORLD_SIZE
    for (let col = 0; col < size; col++) {
      const x = (col + .5) / size * TERRAIN_WORLD_SIZE - HALF
      hard[row * size + col] = lawnAt(x, z) && lawnAt(x + 1.2, z) && lawnAt(x - 1.2, z) && lawnAt(x, z + 1.2) && lawnAt(x, z - 1.2) ? 1 : 0
    }
  }
  const mask = new Float32Array(size * size)
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      let sum = 0
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          const r = Math.min(size - 1, Math.max(0, row + dr)), c = Math.min(size - 1, Math.max(0, col + dc))
          sum += hard[r * size + c]
        }
      }
      // A cell keeps its full value only when every neighbour is lawn, so no stroke reaches a wall.
      mask[row * size + col] = hard[row * size + col] ? Math.max(0, (sum - 5) / 4) : 0
    }
  }
  return mask
}
