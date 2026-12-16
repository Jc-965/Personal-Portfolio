// Where the small things stand: grass, flowers, reeds, shrubs, rocks, and logs. Each kind is scattered once per
// world from the baked terrain, so the valley is the same on every frame and on every visit to that world.
import * as THREE from 'three'
import { activeWorld, terrainGrid, terrainShade, worldLayout } from './terrainCache.ts'
import { cnoise, getTerrainSample, TERRAIN_HALF_SIZE, TERRAIN_SEGMENTS, TERRAIN_WORLD_SIZE, type TerrainSample } from './terrainField.ts'
import { placementRandom, type PlacedObject } from './placement.ts'
import { footings, perchOf } from './worldLayout.ts'
import { WATER_LEVEL, type World } from './worlds.ts'

interface ScatterOptions {
  /** Side of the grid cell that holds at most one object. */
  cell: number
  seed: number
  max: number
  scale: [number, number]
  /** Chance from 0 to 1 that a cell with this ground keeps its object. */
  density: (sample: TerrainSample, x: number, z: number) => number
  /** Half the width in world units of the strip kept clear between each perch and its landmark. */
  clear?: number
}

/**
 * One jittered candidate per grid cell, kept with the probability that `density` gives for the ground there. The
 * cost grows with the area and not with the square of the count, so a few thousand objects stay cheap.
 */
function scatter({ cell, seed, max, scale, density, clear = 0 }: ScatterOptions): PlacedObject[] {
  const rand = placementRandom(seed + activeWorld().seed * 131)
  const grid = terrainGrid()
  const reach = TERRAIN_HALF_SIZE - 3
  // Nothing grows through the floor of a hut or a tent, or in the ring of a fire.
  const { sites } = worldLayout()
  const solid = sites.flatMap(footings)
  // A visitor arrives at a perch looking at its landmark, so nothing tall stands on the walk between the two.
  const walks = clear ? sites.map(site => ({ from: perchOf(site), to: site })) : []
  const kept: PlacedObject[] = []
  for (let z = -reach; z < reach; z += cell) {
    for (let x = -reach; x < reach; x += cell) {
      const px = x + rand() * cell, pz = z + rand() * cell
      const roll = rand(), turn = rand(), size = rand()
      const sample = getTerrainSample(px, pz, grid)
      if (roll >= density(sample, px, pz)) continue
      if (solid.some(footing => Math.hypot(px - footing.x, pz - footing.z) < footing.radius + .4)) continue
      if (walks.some(({ from, to }) => {
        const wx = to.x - from.x, wz = to.z - from.z
        const along = Math.min(1, Math.max(0, ((px - from.x) * wx + (pz - from.z) * wz) / (wx * wx + wz * wz)))
        return Math.hypot(px - from.x - wx * along, pz - from.z - wz * along) < clear
      })) continue
      kept.push({
        position: new THREE.Vector3(px, sample.height, pz),
        rotation: turn * Math.PI * 2,
        scale: scale[0] + (scale[1] - scale[0]) * size,
        sample,
      })
    }
  }
  if (kept.length <= max) return kept
  // Thin evenly across the valley when the ground offers more places than the budget allows.
  const step = kept.length / max
  return Array.from({ length: max }, (_, i) => kept[Math.floor(i * step)])
}

const dry = (sample: TerrainSample) => sample.height > WATER_LEVEL + .35
const patch = (x: number, z: number, scale: number, offset: number) => cnoise(x * scale + offset, z * scale - offset) * .5 + .5

export interface Population {
  grass: PlacedObject[]
  flowers: PlacedObject[]
  reeds: PlacedObject[]
  shrubs: PlacedObject[]
  rocks: PlacedObject[]
  logs: PlacedObject[]
}

let cache: { world: World; isMobile: boolean; population: Population } | undefined

/** Everything small that stands in the active world. Phones get about a quarter of it. */
export function population(isMobile: boolean): Population {
  const world = activeWorld()
  if (cache?.world === world && cache.isMobile === isMobile) return cache.population
  const few = isMobile ? .237 : 1
  const desert = world.kind === 1, glacier = world.kind === 2
  const snowLine = glacier ? 3.6 : 15
  const population: Population = {
    grass: scatter({
      cell: 1.4, seed: 33333, max: Math.round((desert ? 1000 : 1900) * few), scale: [.8, 1.7],
      density: s => dry(s) && s.height < snowLine && s.slope < .6
        ? (s.meadow * 1.1 + s.moisture * .35 - s.rocky * .8 - s.forest * .25) * (desert ? .5 : 1) : 0,
    }),
    // Flowers grow in drifts, so a low-frequency mask gathers them into patches.
    flowers: scatter({
      cell: 1.1, seed: 51177, max: Math.round(560 * few), scale: [.8, 1.5],
      density: (s, x, z) => dry(s) && s.height < snowLine && s.slope < .45 && s.meadow > .2
        ? Math.max(0, patch(x, z, .07, 31) - (desert ? .66 : .58)) * 4.5 : 0,
    }),
    reeds: scatter({
      cell: 1.2, seed: 72019, max: Math.round(230 * few), scale: [.7, 1.35],
      density: (s, x, z) => s.height > WATER_LEVEL - .35 && s.height < WATER_LEVEL + .5 && s.slope < .5 && !glacier
        ? Math.max(0, patch(x, z, .11, 77) - .42) * 3 : 0,
    }),
    shrubs: scatter({
      cell: 4.6, seed: 45112, max: Math.round(60 * few), scale: [.8, 1.5], clear: 2.2,
      density: s => dry(s) && s.height < snowLine + 2 && s.slope < .6 ? .1 + s.forest * .16 + s.meadow * .08 : 0,
    }),
    rocks: scatter({
      cell: 5.6, seed: 99881, max: Math.round(68 * few), scale: [.7, 1.9], clear: 2.6,
      density: s => s.height > WATER_LEVEL - .6 && s.height < 16 ? .04 + s.rocky * .5 + (s.slope > .34 ? .2 : 0) + (desert ? .08 : 0) : 0,
    }),
    logs: scatter({
      cell: 12, seed: 78231, max: Math.round(12 * few), scale: [.85, 1.6], clear: 2.6,
      density: s => dry(s) && s.height < 7.4 && s.slope < .4 && !desert && !glacier ? .12 + s.forest * .3 : 0,
    }),
  }
  cache = { world, isMobile, population }
  return population
}

/** The baked sunlight at a point in the valley: 1 in the open, 0 in the shadow of a mountain. */
export function sunlightAt(x: number, z: number) {
  const shade = terrainShade()
  if (!shade) return 1
  const stride = TERRAIN_SEGMENTS + 1
  const column = Math.round((x + TERRAIN_HALF_SIZE) / TERRAIN_WORLD_SIZE * TERRAIN_SEGMENTS)
  const row = Math.round((z + TERRAIN_HALF_SIZE) / TERRAIN_WORLD_SIZE * TERRAIN_SEGMENTS)
  return shade[Math.min(TERRAIN_SEGMENTS, Math.max(0, row)) * stride + Math.min(TERRAIN_SEGMENTS, Math.max(0, column))]
}
