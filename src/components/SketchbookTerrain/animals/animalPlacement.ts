import { Vector3 } from 'three'
import { placementRandom } from '../placement.ts'
import { activeWorld, terrainGrid, worldLayout } from '../terrainCache.ts'
import { TERRAIN_HALF_SIZE, getTerrainSample, type TerrainSample } from '../terrainField.ts'
import { footings, perchOf } from '../worldLayout.ts'
import { WATER_LEVEL } from '../worlds.ts'
import type { AnimalType } from './animalDefinitions.ts'

type Habitat = (sample: TerrainSample) => boolean

interface Spot {
  x: number
  z: number
  sample: TerrainSample
}

interface Species {
  type: AnimalType
  /** How many to place on a desktop in each biome, and how many on a phone. */
  count: readonly [number, number, number]
  phone: number
  /** Animals per group. The first member picks the place and the rest settle around it. */
  group: number
  /** How close to the first member the others stand, nearest and farthest. */
  spread: readonly [number, number]
  /** Distance kept between two groups of the species. */
  apart: number
  habitat: Habitat
  scale: (rand: () => number, first: boolean) => number
}

/** Half the width of the square that animals start in. */
const RANGE = TERRAIN_HALF_SIZE - 20
/** No two animals start closer than this. */
const GAP = 2.4
/** Animals start at least this far from the walk between a perch and its landmark. */
const WALK_ROOM = 3.5
const dry = (sample: TerrainSample) => sample.height > WATER_LEVEL + .35

// The biomes are forest lake, desert mesas, and glacier. The forest holds twenty animals, which the unit test
// counts. The desert trades capybaras for devils and rabbits, and the glacier carries a larger deer herd.
const SPECIES: Species[] = [
  {
    type: 'deer', count: [4, 4, 6], phone: 2, group: 6, spread: [3.5, 10], apart: 0,
    habitat: s => s.height > -.2 && s.height < 7.4 && s.slope < .58 && (s.meadow > .24 || s.forest > .45),
    scale: (rand, first) => first ? 3 : 2.5 + rand() * .35,
  },
  {
    type: 'capybara', count: [4, 3, 2], phone: 1, group: 4, spread: [2.5, 7], apart: 0,
    habitat: s => s.moisture > .58 && s.height > -.2 && s.height < 3.2 && s.slope < .56,
    scale: rand => 2.2 + rand() * .5,
  },
  {
    type: 'rabbit', count: [4, 5, 5], phone: 2, group: 2, spread: [1.8, 4.5], apart: 14,
    habitat: s => s.height > -.2 && s.height < 5.8 && s.slope < .54 && s.meadow > .21,
    scale: rand => 2 + rand() * .3,
  },
  {
    type: 'tasmanianDevil', count: [2, 3, 2], phone: 1, group: 1, spread: [0, 0], apart: 22,
    habitat: s => s.height > -.2 && s.height < 6.8 && s.slope < .64 && s.moisture < .68,
    scale: rand => 2.3 + rand() * .3,
  },
  {
    type: 'scotty', count: [3, 3, 3], phone: 1, group: 1, spread: [0, 0], apart: 16,
    habitat: s => s.height > -.2 && s.height < 5.8 && s.slope < .5 && (s.meadow > .2 || s.forest > .22),
    scale: rand => 2.3 + rand() * .3,
  },
  {
    type: 'bird', count: [3, 4, 4], phone: 1, group: 1, spread: [0, 0], apart: 10,
    habitat: s => s.height > 1.2 && s.height < 10.8 && s.slope < .76,
    scale: rand => 3 + rand() * .4,
  },
]

/**
 * Where every animal starts. Deer start as one herd near the site on open ground, capybaras as one group near the
 * main water, and rabbits in pairs. The first terrier starts near the first trailhead, so a visitor on foot meets a
 * dog early. Every species has at least one animal on every world, whatever its terrain offers.
 */
export function placeAnimals(isMobile: boolean) {
  const world = activeWorld()
  const grid = terrainGrid()
  const rand = placementRandom(54321 + world.seed * 137)
  const animals: { type: AnimalType; position: Vector3; rotation: number; scale: number; isFlying: boolean }[] = []

  const clear = (x: number, z: number, gap: number, type?: AnimalType) => animals.every(other =>
    (type && other.type !== type) || Math.hypot(other.position.x - x, other.position.z - z) >= gap)

  // Animals start off the walk from each perch to its landmark and outside the landmark itself, so none of them
  // blocks a visitor's first look at the place.
  const { perches, sites, water } = worldLayout()
  const walks = sites.map(site => ({ from: perchOf(site), to: site }))
  const solid = sites.flatMap(footings)
  const unblocking = (x: number, z: number) =>
    walks.every(({ from, to }) => {
      const wx = to.x - from.x, wz = to.z - from.z
      const along = Math.min(1, Math.max(0, ((x - from.x) * wx + (z - from.z) * wz) / (wx * wx + wz * wz)))
      return Math.hypot(x - from.x - wx * along, z - from.z - wz * along) >= WALK_ROOM
    }) && solid.every(footing => Math.hypot(x - footing.x, z - footing.z) >= footing.radius + 1.2)

  // Try random points until one passes. With `around`, the points fall in a ring around that place.
  const find = (accept: (sample: TerrainSample, x: number, z: number) => boolean,
    around?: { x: number; z: number; near: number; far: number }): Spot | null => {
    for (let attempt = 0; attempt < 420; attempt++) {
      let x: number, z: number
      if (around) {
        const angle = rand() * Math.PI * 2
        const reach = around.near + (around.far - around.near) * Math.sqrt(rand())
        x = around.x + Math.cos(angle) * reach
        z = around.z + Math.sin(angle) * reach
      } else {
        x = (rand() * 2 - 1) * RANGE
        z = (rand() * 2 - 1) * RANGE
      }
      if (Math.abs(x) > RANGE || Math.abs(z) > RANGE || !unblocking(x, z)) continue
      const sample = getTerrainSample(x, z, grid)
      if (accept(sample, x, z)) return { x, z, sample }
    }
    return null
  }

  // The flattest dry point of a coarse grid, for a world that offers nothing better.
  const lastResort = (): Spot => {
    let best: Spot = { x: 0, z: 0, sample: getTerrainSample(0, 0, grid) }
    let bestScore = -Infinity
    for (let z = 4 - RANGE; z <= RANGE - 4; z += 12) {
      for (let x = 4 - RANGE; x <= RANGE - 4; x += 12) {
        const sample = getTerrainSample(x, z, grid)
        const score = (dry(sample) ? 10 : sample.height) - sample.slope * 4 - (clear(x, z, GAP) ? 0 : 3)
        if (score > bestScore) {
          bestScore = score
          best = { x, z, sample }
        }
      }
    }
    return best
  }

  const trailhead = perches[0]
  // The landmark on the main shore, or the middle of the water in a layout without landmarks, and the site on
  // open ground where the herd grazes.
  const bank = sites[1] ?? water
  const pasture = sites[3]
  for (const species of SPECIES) {
    const count = isMobile ? species.phone : species.count[world.kind] ?? species.count[0]
    const open: Habitat = s => dry(s) && s.height < 12 && s.slope < .62
    let leader: Spot | null = null
    for (let i = 0; i < count; i++) {
      const first = i % species.group === 0
      const fits = (habitat: Habitat, gap: number) => (sample: TerrainSample, x: number, z: number) =>
        dry(sample) && habitat(sample) && clear(x, z, GAP) && (!first || clear(x, z, gap, species.type))
      const ring = leader && !first ? { x: leader.x, z: leader.z, near: species.spread[0], far: species.spread[1] } : undefined
      // Where the first of a species is wanted: a terrier by the trailhead, the capybaras along the shore a short
      // way from its landmark, where they leave the arrival view open, and the deer within sight of the site on
      // open ground.
      const wanted = i > 0 ? undefined
        : species.type === 'scotty' && trailhead ? { x: trailhead.x, z: trailhead.z, near: 7, far: 15 }
        : species.type === 'capybara' && bank ? { x: bank.x, z: bank.z, near: 12, far: 28 }
        : species.type === 'deer' && pasture ? { x: pasture.x, z: pasture.z, near: 14, far: 34 }
        : undefined

      // Prefer the species' habitat near its group, then any open ground near it, then the same two anywhere.
      const spot: Spot = (wanted && (find(fits(species.habitat, 0), wanted) ?? find(fits(open, 0), wanted)))
        ?? (ring && (find(fits(species.habitat, 0), ring) ?? find(fits(open, 0), ring)))
        ?? find(fits(species.habitat, species.apart))
        ?? find(fits(open, species.apart / 2))
        ?? find(fits(open, 0))
        ?? find(sample => dry(sample))
        ?? lastResort()
      if (first) leader = spot

      const isFlying = species.type === 'bird'
      const position = new Vector3(spot.x, spot.sample.height, spot.z)
      if (isFlying) position.y += 4.5 + rand() * 3.5
      animals.push({
        type: species.type,
        position,
        rotation: rand() * Math.PI * 2,
        scale: species.scale(rand, i === 0),
        isFlying,
      })
    }
  }

  return animals
}
