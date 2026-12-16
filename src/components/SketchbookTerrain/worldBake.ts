// The whole bake of a world as one job. The worker runs it off the main thread, and the cache runs the same
// function directly when no worker is available, so both paths produce identical data.
import { atmosphereFor } from './atmosphere.ts'
import {
  bakeGrid, bakeOcclusion, bakeOuterTerrain, bakeShade, sampleGrid, scatterFarTrees, type OuterTerrain,
} from './terrainField.ts'
import { planLayout, type WorldLayout } from './worldLayout.ts'
import { createWorldField } from './worldShape.ts'
import type { World } from './worlds.ts'

export interface BakedWorld {
  /** Height, moisture, drainage, and meadow per grid vertex. */
  grid: Float32Array
  /** Sunlight per grid vertex, 0 in full shadow to 1 fully lit, with the grid and the outer terrain both casting. */
  shade: Float32Array
  /** Sunlight per grid vertex with only the outer terrain casting. */
  occlusion: Float32Array
  outer: OuterTerrain
  layout: WorldLayout
}

export function bakeWorld(world: World): BakedWorld {
  const field = createWorldField(world)
  const sun = atmosphereFor(world).sun
  const grid = bakeGrid(field)
  const outer = bakeOuterTerrain(field, grid)
  outer.trees = scatterFarTrees(world, outer)
  const occlusion = bakeOcclusion(outer, grid, sun)
  const shade = bakeShade((x, z) => sampleGrid(grid, x, z), sun, occlusion)
  return { grid, shade, occlusion, outer, layout: planLayout(world, field, grid, sun, outer) }
}

/** The buffers of a baked world, for a worker to hand over without copying. */
export function bakedBuffers({ grid, shade, occlusion, outer }: BakedWorld) {
  return [grid, shade, occlusion, outer.positions, outer.field, outer.indices, outer.trees]
    .map(array => array.buffer as ArrayBuffer)
}
