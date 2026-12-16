// Where the small things stand: reeds, shrubs, rocks, logs, and the ground litter of each kind of world. Each
// kind is scattered once per world from the baked terrain, so the valley is the same on every frame and on every
// visit to that world. Grass and flowers are not in these lists. GroundCover.tsx grows them around the camera.
import * as THREE from 'three'
import { activeWorld, groundHeight, groundSample, terrainShade, worldLayout } from './terrainCache.ts'
import {
  cnoise, TERRAIN_HALF_SIZE, TERRAIN_SEGMENTS, TERRAIN_WORLD_SIZE, WALK_HALF_SIZE, type TerrainSample,
} from './terrainField.ts'
import { placementRandom, type PlacedObject } from './placement.ts'
import { keepOut } from './region.ts'
import { perchOf } from './worldLayout.ts'
import { WATER_LEVEL, type World } from './worlds.ts'
import { campusFor } from './campus/gate.ts'

type Density = (sample: TerrainSample, x: number, z: number) => number

interface ScatterOptions {
  /** Side of the grid cell that holds at most one object. */
  cell: number
  seed: number
  max: number
  scale: [number, number]
  /** Chance from 0 to 1 that a cell with this ground keeps its object. */
  density: Density
  /** Half the width in world units of the strip kept clear between each perch and its landmark. */
  clear?: number
  /** Lowest and highest ground that can hold the object. A cell outside the range is skipped before it is sampled. */
  heights?: [number, number]
  /** Half the side of the square that is scattered over. */
  reach: number
}

/**
 * One jittered candidate per grid cell, kept with the probability that `density` gives for the ground there. The
 * cost grows with the area and not with the square of the count, so a few thousand objects stay cheap.
 */
function scatter({ cell, seed, max, scale, density, clear = 0, heights, reach }: ScatterOptions): PlacedObject[] {
  const rand = placementRandom(seed + activeWorld().seed * 131)
  // Nothing grows through the floor of a hut or a tent, in the ring of a fire, or inside a story place.
  const { sites } = worldLayout()
  const solid = keepOut()
  // A visitor arrives at a perch looking at its landmark, so nothing tall stands on the walk between the two.
  const walks = clear ? sites.map(site => ({ from: perchOf(site), to: site })) : []
  const kept: PlacedObject[] = []
  for (let z = -reach; z < reach; z += cell) {
    for (let x = -reach; x < reach; x += cell) {
      const px = x + rand() * cell, pz = z + rand() * cell
      const roll = rand(), turn = rand(), size = rand()
      if (heights) {
        const height = groundHeight(px, pz)
        if (height < heights[0] || height > heights[1]) continue
      }
      const sample = groundSample(px, pz)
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

/** A kind of ground litter. sceneryModels.ts has the model of each kind. */
export type LitterKind =
  | 'fern' | 'mushrooms' | 'stump' | 'lilypad'
  | 'agave' | 'tumbleweed' | 'bones'
  | 'ice' | 'erratic' | 'cotton' | 'driftwood'

interface LitterRule {
  kind: LitterKind
  cell: number
  /** The most a desktop draws across the whole walkable land. */
  max: number
  scale: [number, number]
  heights?: [number, number]
  clear?: number
  density: Density
}

// What grows in each kind of world: the height where plants stop, whether reeds and fallen logs belong there, how
// much extra loose rock lies on the open ground, and the litter that sets the place apart. The first entry is the
// forest lake, the second the desert, and the third the glacier. A kind without an entry takes the first.
const GROWTH: { snowLine: number; reeds: boolean; logs: boolean; stony: number; litter: LitterRule[] }[] = [
  {
    snowLine: 15, reeds: true, logs: true, stony: 0,
    litter: [
      { kind: 'fern', cell: 2.7, max: 240, scale: [.8, 1.5],
        density: (s, x, z) => dry(s) && s.height < 9 && s.slope < .6 ? (s.forest - .42) * 1.5 * patch(x, z, .09, 12) : 0 },
      { kind: 'mushrooms', cell: 5.5, max: 70, scale: [.8, 1.4], clear: 1.2,
        density: s => dry(s) && s.height < 8 && s.slope < .5 && s.forest > .58 && s.moisture > .4 ? .3 : 0 },
      { kind: 'stump', cell: 11, max: 24, scale: [.8, 1.3], clear: 2.4,
        density: s => dry(s) && s.height < 8 && s.slope < .4 && s.forest > .5 ? .25 : 0 },
      { kind: 'lilypad', cell: 1.5, max: 150, scale: [.7, 1.5], heights: [WATER_LEVEL - 1.3, WATER_LEVEL - .12],
        density: (_s, x, z) => Math.max(0, patch(x, z, .1, 55) - .5) * 4 },
    ],
  },
  {
    snowLine: 15, reeds: true, logs: false, stony: .08,
    litter: [
      { kind: 'agave', cell: 5, max: 120, scale: [.7, 1.5], clear: 2,
        density: s => dry(s) && s.height < 13 && s.slope < .45 && s.moisture < .5 ? .14 + s.meadow * .22 : 0 },
      { kind: 'tumbleweed', cell: 9, max: 44, scale: [.7, 1.4], clear: 2,
        density: s => dry(s) && s.slope < .3 && s.moisture < .4 ? .16 : 0 },
      { kind: 'bones', cell: 30, max: 9, scale: [.9, 1.3], clear: 3,
        density: s => dry(s) && s.slope < .25 && s.moisture < .3 && s.height > 3 ? .3 : 0 },
    ],
  },
  {
    snowLine: 3.6, reeds: false, logs: false, stony: 0,
    litter: [
      { kind: 'ice', cell: 3.1, max: 100, scale: [.6, 1.7], heights: [WATER_LEVEL - .5, WATER_LEVEL + .45],
        density: (s, x, z) => s.slope < .5 ? Math.max(0, patch(x, z, .08, 21) - .4) * 2.4 : 0 },
      { kind: 'erratic', cell: 15, max: 26, scale: [2, 3.6], clear: 4,
        density: s => dry(s) && s.height < 6 && s.slope < .3 ? .2 : 0 },
      { kind: 'cotton', cell: 2.3, max: 220, scale: [.8, 1.4],
        density: (s, x, z) => dry(s) && s.height < 3.3 && s.slope < .4 && s.moisture > .45
          ? Math.max(0, patch(x, z, .08, 9) - .35) * 2.2 : 0 },
      { kind: 'driftwood', cell: 9, max: 24, scale: [.9, 1.6], heights: [WATER_LEVEL + .12, WATER_LEVEL + 1], clear: 2,
        density: s => s.slope < .3 ? .3 : 0 },
    ],
  },
]

export interface Population {
  /** The ground cover grows grass and flowers around the camera, so these two lists are empty. */
  grass: PlacedObject[]
  flowers: PlacedObject[]
  reeds: PlacedObject[]
  shrubs: PlacedObject[]
  rocks: PlacedObject[]
  logs: PlacedObject[]
  /** The ground litter of the world's kind, one list per kind of thing. */
  litter: { kind: LitterKind; items: PlacedObject[] }[]
}

let cache: { world: World; isMobile: boolean; population: Population } | undefined

/**
 * Everything small that stands in the active world. A desktop scatters it over the whole walkable land. A phone
 * gets about a quarter of the count, kept inside the square so that the valley is not thinned.
 */
export function population(isMobile: boolean): Population {
  const world = activeWorld()
  if (cache?.world === world && cache.isMobile === isMobile) return cache.population
  // The campus plants its own shrubs, around its buildings and in its woods.
  const campus = campusFor(world)
  if (campus) return (cache = { world, isMobile, population: campus.population(isMobile) }).population
  const growth = GROWTH[world.kind] ?? GROWTH[0]
  const reach = (isMobile ? TERRAIN_HALF_SIZE : WALK_HALF_SIZE) - 3
  // The walkable land is about two and a half times the square. The budgets grow by a little less.
  const few = isMobile ? .237 : 2.1
  const { snowLine } = growth
  const population: Population = {
    grass: [],
    flowers: [],
    reeds: growth.reeds ? scatter({
      cell: 1.2, seed: 72019, max: Math.round(isMobile ? 55 : 320), scale: [.7, 1.35], reach,
      heights: [WATER_LEVEL - .35, WATER_LEVEL + .5],
      density: (s, x, z) => s.slope < .5 ? Math.max(0, patch(x, z, .11, 77) - .42) * 3 : 0,
    }) : [],
    shrubs: scatter({
      cell: 4.6, seed: 45112, max: Math.round(60 * few), scale: [.8, 1.5], clear: 2.2, reach,
      density: s => dry(s) && s.height < snowLine + 2 && s.slope < .6 ? .1 + s.forest * .16 + s.meadow * .08 : 0,
    }),
    rocks: scatter({
      cell: 5.6, seed: 99881, max: Math.round(68 * few), scale: [.7, 1.9], clear: 2.6, reach,
      density: s => s.height > WATER_LEVEL - .6 && s.height < 16 ? .04 + s.rocky * .5 + (s.slope > .34 ? .2 : 0) + growth.stony : 0,
    }),
    logs: growth.logs ? scatter({
      cell: 12, seed: 78231, max: Math.round(12 * few), scale: [.85, 1.6], clear: 2.6, reach,
      density: s => dry(s) && s.height < 7.4 && s.slope < .4 ? .12 + s.forest * .3 : 0,
    }) : [],
    litter: growth.litter.map((rule, index) => ({
      kind: rule.kind,
      items: scatter({
        cell: rule.cell, seed: 61001 + index * 7919, max: Math.max(2, Math.round(rule.max * (isMobile ? .25 : 1))),
        scale: rule.scale, clear: rule.clear, heights: rule.heights, density: rule.density, reach,
      }),
    })),
  }
  cache = { world, isMobile, population }
  return population
}

/** The baked sunlight at a point: 1 in the open and outside the square, 0 in the shadow of a mountain. */
export function sunlightAt(x: number, z: number) {
  const shade = terrainShade()
  if (!shade || Math.abs(x) > TERRAIN_HALF_SIZE || Math.abs(z) > TERRAIN_HALF_SIZE) return 1
  const stride = TERRAIN_SEGMENTS + 1
  const column = Math.round((x + TERRAIN_HALF_SIZE) / TERRAIN_WORLD_SIZE * TERRAIN_SEGMENTS)
  const row = Math.round((z + TERRAIN_HALF_SIZE) / TERRAIN_WORLD_SIZE * TERRAIN_SEGMENTS)
  return shade[Math.min(TERRAIN_SEGMENTS, Math.max(0, row)) * stride + Math.min(TERRAIN_SEGMENTS, Math.max(0, column))]
}
