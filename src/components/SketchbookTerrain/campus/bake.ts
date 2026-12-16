// The bake of the campus world: the same grid, outer rings, and sunlight that worldBake.ts produces for a
// generated world, read here from the campus plan. The worker runs it, and index.ts runs the same function on the
// main thread when no worker can start.
import { atmosphereFor } from '../atmosphere.ts'
import {
  TERRAIN_HALF_SIZE as HALF, TERRAIN_SEGMENTS as N, TERRAIN_WORLD_SIZE, bakeGrid, bakeOcclusion, bakeOuterTerrain,
  bakeShade, sampleGrid,
} from '../terrainField.ts'
import type { BakedWorld } from '../worldBake.ts'
import type { WorldField } from '../worldShape.ts'
import type { World } from '../worlds.ts'
import type { CampusData } from './campusTypes.ts'
import { campusLayout } from './layout.ts'
import { campusPlan, cellAt, sampleCampus, type Plan } from './plan.ts'
import { seasonOf } from './season.ts'

/** How much of the lawn mask a winter world keeps. Under 0.2 no flowers grow, and the grass thins to a few tufts. */
const WINTER_COVER = .18

/**
 * The campus as the shape of a world. The terrain comes from elevation data, so the seed does not move it, and
 * the seed's season only thins the plants on the lawns. The anchors that a generated world reports are fixed
 * places here: the Cut, Hamerschlag Hall, and Flagstaff Hill.
 */
export function campusField(plan: Plan, world: World): WorldField {
  const cover = seasonOf(world.seed) === 'winter' ? WINTER_COVER : 1
  const cut = { x: plan.toX(89), z: plan.toZ(-70) }
  const hall = { x: plan.toX(-207), z: plan.toZ(-166) }
  const hill = { x: plan.toX(plan.data.peak[0] / 10), z: plan.toZ(plan.data.peak[1] / 10) }
  return {
    sample(x, z, out, o) {
      sampleCampus(plan, x, z, out, o)
      out[o + 3] *= cover
    },
    gap: 0,
    water: cut,
    landmark: hall,
    channel: { ...cut, heading: 0 },
    shore: cut,
    overlook: hill,
    places: [],
  }
}

export function bakeCampus(world: World, data: CampusData): BakedWorld {
  const plan = campusPlan(data)
  const field = campusField(plan, world)
  const sun = atmosphereFor(world).sun
  const grid = bakeGrid(field)
  const outer = bakeOuterTerrain(field, grid, 3)

  // Buildings cast shadows like hills. They never move, so their shadows go into the occlusion layer, which a
  // sculpt stroke keeps when it bakes the sunlight again.
  const size = N + 1, step = TERRAIN_WORLD_SIZE / N
  const far = bakeOcclusion(outer, grid, sun)
  const occlusion = bakeShade((x, z) => Math.max(sampleGrid(grid, x, z), plan.roofAt(x, z)), sun, far)
  // A vertex under a roof was lit as if it stood on the roof. It takes the darkest value among its neighbours on
  // open ground, so the shadow of a wall reaches the foot of the wall.
  const roofed = (row: number, col: number) => cellAt(plan.solid, col * step - HALF, row * step - HALF) > 0
  const shade = occlusion.slice()
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      if (!roofed(row, col)) continue
      let darkest = 1, open = false
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          const r = row + dr, c = col + dc
          if (r < 0 || c < 0 || r >= size || c >= size || roofed(r, c)) continue
          open = true
          darkest = Math.min(darkest, occlusion[r * size + c])
        }
      }
      if (open) shade[row * size + col] = darkest
    }
  }
  occlusion.set(shade)
  return { grid, shade, occlusion, outer, layout: campusLayout(plan, grid, sun) }
}
