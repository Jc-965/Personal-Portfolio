import { Vector3 } from 'three'
import { moodFor } from '../atmosphere.ts'
import { placementRandom } from '../placement.ts'
import { activeWorld, terrainGrid, worldLayout } from '../terrainCache.ts'
import { TERRAIN_HALF_SIZE, getTerrainSample, type TerrainSample } from '../terrainField.ts'
import { footings, perchOf } from '../worldLayout.ts'
import { WATER_LEVEL } from '../worlds.ts'
import { campusFor } from '../campus/gate.ts'
import type { Creature, Variant } from './animalDefinitions.ts'

type Habitat = (sample: TerrainSample) => boolean

interface Spot {
  x: number
  z: number
  sample: TerrainSample
}

/** Where the first animal of a group is wanted: by the first trailhead, on the main shore, and so on. */
type Anchor = 'trailhead' | 'bank' | 'pasture' | 'heights' | 'trees' | 'landmark' | 'anywhere'

/** How one species is placed, whatever the world. */
interface Species {
  /** How close to the first member of a group the others stand, nearest and farthest. */
  spread: readonly [number, number]
  /** Distance kept between two groups of the species. */
  apart: number
  habitat: Habitat
  anchor: Anchor
  scale: (rand: () => number, first: boolean) => number
  /** Starts in the air. */
  flies?: boolean
  /** May start in shallow water. */
  wades?: boolean
  /** The whole group shares one burrow or den, which is placed with it. */
  burrow?: boolean
}

/** How many of a species a kind of world holds. */
interface Share {
  type: Creature
  /** Chance from 0 to 1 that a world has the species at all. */
  chance: number
  /** Fewest and most groups, and fewest and most adults in each group. */
  groups: readonly [number, number]
  size: readonly [number, number]
  /** Chance that a group has young, and the most young it has. */
  young?: readonly [number, number]
  /** Present only in a world at dusk. */
  dusk?: boolean
}

export interface PlacedAnimal {
  type: Creature
  variant: Variant
  position: Vector3
  rotation: number
  scale: number
  isFlying: boolean
  /** Animals that were placed together share a group number. */
  group: number
  /** Index in the list of the parent that a young animal follows, or -1. */
  parent: number
  /** Index in `burrows` of the burrow or den that the animal hides in, or -1. */
  burrow: number
}

export interface Burrow {
  x: number
  y: number
  z: number
  /** The way its hole faces, as a yaw for a model that faces +x. */
  rotation: number
  scale: number
}

export interface Fauna {
  animals: PlacedAnimal[]
  burrows: Burrow[]
  /** Where the stick lies when the world begins. */
  stick: { x: number; z: number; rotation: number }
}

/** Half the width of the square that animals start in. */
const RANGE = TERRAIN_HALF_SIZE - 20
/** No two animals start closer than this. */
const GAP = 2.4
/** Animals start at least this far from the walk between a perch and its landmark. */
const WALK_ROOM = 3.5
/** The most animals in a world on a desktop, and the number on a phone. */
const DESKTOP_LIMIT = 30
const PHONE_COUNT = 8
/** A young animal's size as a share of an adult's. */
const YOUNG_SIZE = .58
/** How far from its anchor the first member of a group starts, nearest and farthest. */
const RINGS: Record<Anchor, readonly [number, number]> = {
  trailhead: [7, 15], bank: [10, 28], pasture: [14, 34], heights: [6, 26], trees: [10, 30], landmark: [6, 16],
  anywhere: [0, 0],
}
const dry = (sample: TerrainSample) => sample.height > WATER_LEVEL + .35
const open: Habitat = s => dry(s) && s.height < 12 && s.slope < .62

const SPECIES: Record<Creature, Species> = {
  deer: {
    spread: [3.5, 10], apart: 30, anchor: 'pasture',
    habitat: s => s.height > -.2 && s.height < 7.4 && s.slope < .58 && (s.meadow > .24 || s.forest > .45),
    scale: (rand, first) => first ? 3 : 2.5 + rand() * .35,
  },
  capybara: {
    spread: [2.5, 7], apart: 30, anchor: 'bank',
    habitat: s => s.moisture > .58 && s.height > -.2 && s.height < 3.2 && s.slope < .56,
    scale: rand => 2.2 + rand() * .5,
  },
  rabbit: {
    spread: [1.8, 4.5], apart: 14, anchor: 'anywhere', burrow: true,
    habitat: s => s.height > -.2 && s.height < 5.8 && s.slope < .54 && s.meadow > .21,
    scale: rand => 2 + rand() * .3,
  },
  tasmanianDevil: {
    spread: [0, 0], apart: 22, anchor: 'anywhere',
    habitat: s => s.height > -.2 && s.height < 6.8 && s.slope < .64 && s.moisture < .68,
    scale: rand => 2.3 + rand() * .3,
  },
  scotty: {
    spread: [0, 0], apart: 16, anchor: 'landmark',
    habitat: s => s.height > -.2 && s.height < 5.8 && s.slope < .5 && (s.meadow > .2 || s.forest > .22),
    scale: rand => 2.3 + rand() * .3,
  },
  bird: {
    spread: [0, 0], apart: 10, anchor: 'anywhere', flies: true,
    habitat: s => s.height > 1.2 && s.height < 10.8 && s.slope < .76,
    scale: rand => 3 + rand() * .4,
  },
  // The den is placed among trees and well away from every trailhead, and the fox starts inside it.
  fox: {
    spread: [0, 0], apart: 30, anchor: 'trees', burrow: true,
    habitat: s => s.height > .2 && s.height < 8 && s.slope < .5 && s.forest > .3,
    scale: rand => 2.25 + rand() * .25,
  },
  squirrel: {
    spread: [2, 6], apart: 16, anchor: 'trees',
    habitat: s => s.height > -.2 && s.height < 7.5 && s.slope < .6 && s.forest > .3,
    scale: rand => 1.9 + rand() * .3,
  },
  goat: {
    spread: [3, 9], apart: 28, anchor: 'heights',
    habitat: s => s.height > 2.6 && s.height < 14 && s.slope < .85 && (s.rocky > .25 || s.height > 5),
    scale: (rand, first) => first ? 2.8 : 2.4 + rand() * .3,
  },
  penguin: {
    spread: [1.6, 5], apart: 26, anchor: 'bank',
    habitat: s => s.height > -.25 && s.height < 2.2 && s.slope < .45,
    scale: rand => 2.15 + rand() * .35,
  },
  tortoise: {
    spread: [0, 0], apart: 18, anchor: 'anywhere',
    habitat: s => s.height > -.1 && s.height < 6 && s.slope < .36 && s.moisture < .62,
    scale: rand => 2.2 + rand() * .5,
  },
  heron: {
    spread: [0, 0], apart: 30, anchor: 'bank', wades: true,
    habitat: s => s.height > WATER_LEVEL - .3 && s.height < WATER_LEVEL + .7 && s.slope < .5,
    scale: rand => 2.2 + rand() * .2,
  },
}

// The animals of each kind of world, in order of importance: when a world draws more animals than it may hold, the
// ones nearest the end of a list go first. A terrier and a few birds are in every world. The forest lake has the
// most species. The desert trades the squirrels for tortoises and goats, and the glacier has penguins on its shore.
const FOREST: Share[] = [
  { type: 'scotty', chance: 1, groups: [2, 3], size: [1, 1] },
  { type: 'deer', chance: 1, groups: [1, 1], size: [3, 5], young: [.8, 2] },
  { type: 'rabbit', chance: 1, groups: [1, 2], size: [2, 2], young: [.6, 2] },
  { type: 'bird', chance: 1, groups: [3, 4], size: [1, 1] },
  { type: 'capybara', chance: 1, groups: [1, 1], size: [2, 4], young: [.5, 1] },
  { type: 'squirrel', chance: 1, groups: [1, 2], size: [1, 2] },
  { type: 'fox', chance: 1, groups: [1, 1], size: [1, 1], dusk: true },
  { type: 'heron', chance: .6, groups: [1, 1], size: [1, 1] },
  { type: 'tasmanianDevil', chance: .55, groups: [1, 2], size: [1, 1] },
]
const DESERT: Share[] = [
  { type: 'scotty', chance: 1, groups: [2, 3], size: [1, 1] },
  { type: 'tasmanianDevil', chance: 1, groups: [2, 3], size: [1, 1] },
  { type: 'rabbit', chance: 1, groups: [2, 2], size: [2, 2], young: [.5, 2] },
  { type: 'bird', chance: 1, groups: [3, 4], size: [1, 1] },
  { type: 'tortoise', chance: 1, groups: [2, 3], size: [1, 1] },
  { type: 'capybara', chance: .8, groups: [1, 1], size: [2, 3], young: [.4, 1] },
  { type: 'fox', chance: 1, groups: [1, 1], size: [1, 1], dusk: true },
  { type: 'goat', chance: .7, groups: [1, 1], size: [2, 4], young: [.5, 1] },
  { type: 'deer', chance: .5, groups: [1, 1], size: [2, 3], young: [.5, 1] },
  { type: 'heron', chance: .4, groups: [1, 1], size: [1, 1] },
]
const GLACIER: Share[] = [
  { type: 'scotty', chance: 1, groups: [2, 3], size: [1, 1] },
  { type: 'deer', chance: 1, groups: [1, 1], size: [3, 6], young: [.7, 2] },
  { type: 'penguin', chance: 1, groups: [1, 1], size: [3, 5], young: [.7, 2] },
  { type: 'rabbit', chance: 1, groups: [1, 2], size: [2, 2], young: [.5, 1] },
  { type: 'bird', chance: 1, groups: [2, 4], size: [1, 1] },
  { type: 'goat', chance: .85, groups: [1, 1], size: [2, 3], young: [.5, 1] },
  { type: 'fox', chance: 1, groups: [1, 1], size: [1, 1], dusk: true },
  { type: 'tasmanianDevil', chance: .4, groups: [1, 1], size: [1, 1] },
  { type: 'capybara', chance: .35, groups: [1, 1], size: [2, 2] },
]
// A campus: the terrier is the school's mascot, and squirrels, rabbits, and birds share the lawns with it. Any
// kind of world without a list of its own gets this one.
const CAMPUS: Share[] = [
  { type: 'scotty', chance: 1, groups: [3, 5], size: [1, 1] },
  { type: 'squirrel', chance: 1, groups: [3, 4], size: [1, 2] },
  { type: 'rabbit', chance: 1, groups: [1, 2], size: [2, 2], young: [.6, 2] },
  { type: 'bird', chance: 1, groups: [4, 5], size: [1, 1] },
  { type: 'fox', chance: .6, groups: [1, 1], size: [1, 1], dusk: true },
]
const FAUNA: readonly Share[][] = [FOREST, DESERT, GLACIER]

/** The species a phone always has when the kind of world lists them. The rest of its animals vary with the seed. */
const STAPLES: readonly Creature[] = ['scotty', 'deer', 'rabbit', 'bird']

interface Group {
  type: Creature
  adults: number
  young: number
}

/** Decide which species a world has and how many of each, before any of them is given a place. */
function roster(kind: number, dusk: boolean, isMobile: boolean, rand: () => number): Group[] {
  const shares = (FAUNA[kind] ?? CAMPUS).filter(share => !share.dusk || dusk)
  const between = ([low, high]: readonly [number, number]) => low + Math.floor(rand() * (high - low + 1))
  // Draw every share, present or not, so that one species' luck does not shift the numbers of the next.
  const drawn = shares.map(share => {
    const present = rand() < share.chance
    const groups = Array.from({ length: between(share.groups) }, (): Group => ({
      type: share.type,
      adults: between(share.size),
      young: share.young && rand() < share.young[0] ? 1 + Math.floor(rand() * share.young[1]) : 0,
    }))
    return { share, present, groups, luck: rand() }
  }).filter(entry => entry.present)

  if (!isMobile) {
    // A world that drew more than it may hold is trimmed from the end of the list. Each rule below is applied
    // to every group in turn until the world fits: large groups shrink first, then a third group of a species
    // goes, then the young, and a second group last. The last animal of a species always stays.
    const groups = drawn.flatMap(entry => entry.groups)
    const total = () => groups.reduce((sum, group) => sum + group.adults + group.young, 0)
    const groupsOf = (type: Creature) => groups.filter(group => group.type === type).length
    const drop = (group: Group) => { groups.splice(groups.indexOf(group), 1) }
    const cuts: [(group: Group) => boolean, (group: Group) => void][] = [
      [group => group.adults > 3, group => { group.adults-- }],
      [group => group.young > 1, group => { group.young-- }],
      [group => group.adults > 2, group => { group.adults-- }],
      [group => groupsOf(group.type) > 2, drop],
      [group => group.young > 0, group => { group.young-- }],
      [group => groupsOf(group.type) > 1, drop],
    ]
    for (const [surplus, cut] of cuts) {
      for (let i = groups.length - 1; i >= 0 && total() > DESKTOP_LIMIT; i--) {
        const group = groups[i]
        while (groups[i] === group && surplus(group) && total() > DESKTOP_LIMIT) cut(group)
      }
    }
    return groups
  }

  // A phone holds eight animals: one of each staple and of the fox at dusk, one fawn or kit, and then one of each
  // other species in an order that the seed shuffles. Second animals fill whatever is left.
  const groups: Group[] = []
  let left = PHONE_COUNT
  const add = (type: Creature) => {
    if (left <= 0) return
    groups.push({ type, adults: 1, young: 0 })
    left--
  }
  for (const entry of drawn) if (STAPLES.includes(entry.share.type) || entry.share.dusk) add(entry.share.type)
  const family = groups.find(group => group.type === 'deer') ?? groups.find(group => group.type === 'rabbit')
  if (family && left > 0) {
    family.young = 1
    left--
  }
  const others = drawn.filter(entry => !groups.some(group => group.type === entry.share.type)).sort((a, b) => a.luck - b.luck)
  for (const entry of others) add(entry.share.type)
  for (let round = 0; left > 0 && round < 4; round++) {
    for (const group of groups) {
      if (left > 0 && group.type !== 'fox' && group.type !== 'heron') {
        group.adults++
        left--
      }
    }
  }
  return groups
}

/**
 * Where every animal starts, with the burrows and the stick. A world's species and their numbers come from its
 * kind and its seed. A herd starts together on open ground and capybaras on the main shore. Rabbits start beside
 * their burrow, the fox inside its den, and the first terrier near the first trailhead, so a visitor on foot meets
 * a dog early. The young start beside a parent.
 */
export function placeFauna(isMobile: boolean): Fauna {
  const world = activeWorld()
  const grid = terrainGrid()
  const rand = placementRandom(54321 + world.seed * 137)
  const animals: PlacedAnimal[] = []
  const burrows: Burrow[] = []

  const clear = (x: number, z: number, gap: number, type?: Creature) => animals.every(other =>
    (type && other.type !== type) || Math.hypot(other.position.x - x, other.position.z - z) >= gap)

  // Animals start off the walk from each perch to its landmark and outside the landmark itself, so none of them
  // blocks a visitor's first look at the place.
  const { perches, sites, water } = worldLayout()
  const walks = sites.map(site => ({ from: perchOf(site), to: site }))
  const solid = sites.flatMap(footings)
  // On the campus the animals start on open ground: off the paving and outside every building.
  const habitable = campusFor(world)?.habitable
  const unblocking = (x: number, z: number) => habitable?.(x, z) !== false &&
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

  // The place that a group is anchored to, with the nearest and farthest that its first member starts from it.
  // The first four sites of a layout are among trees, on the main shore, on high ground, and on open ground. A
  // layout without landmarks has no anchor but the water.
  const anchored = (anchor: Anchor) => {
    const place = anchor === 'trailhead' ? perches[0]
      : anchor === 'bank' ? sites[1] ?? water
      : anchor === 'pasture' ? sites[3]
      : anchor === 'heights' ? sites[2]
      : anchor === 'trees' ? sites[0]
      : anchor === 'landmark' ? sites[Math.floor(rand() * sites.length)]
      : undefined
    return place ? { x: place.x, z: place.z, near: RINGS[anchor][0], far: RINGS[anchor][1] } : undefined
  }
  const farFromTrailheads = (x: number, z: number) => perches.every(perch => Math.hypot(perch.x - x, perch.z - z) > 20)

  const groups = roster(world.kind, moodFor(world) === 'dusk', isMobile, rand)
  let herdLed = false
  groups.forEach((group, groupIndex) => {
    const species = SPECIES[group.type]
    const earlier = animals.some(animal => animal.type === group.type)
    const stands = (sample: TerrainSample) => species.wades || dry(sample)
    let leader: Spot | null = null
    let burrow = -1
    const adults: number[] = []
    for (let i = 0; i < group.adults + group.young; i++) {
      const young = i >= group.adults
      const first = i === 0
      const fits = (habitat: Habitat, gap: number) => (sample: TerrainSample, x: number, z: number) =>
        stands(sample) && habitat(sample) && clear(x, z, GAP) && (!first || clear(x, z, gap, group.type)) &&
        (!first || group.type !== 'fox' || farFromTrailheads(x, z))
      // The first terrier of a world starts by the first trailhead, and the others by a landmark. The first
      // group of any other species starts by its anchor, and a second group wherever its habitat is.
      const wanted = !first ? undefined
        : group.type === 'scotty' ? anchored(earlier ? 'landmark' : 'trailhead')
        : earlier ? undefined : anchored(species.anchor)
      // A young animal starts beside its parent, and the rest of a group around its first member. The young go
      // to the last adults of a group, which leaves the antlered leader of a herd without one.
      const parent = young ? adults[adults.length - 1 - (i - group.adults) % adults.length] : -1
      const ring = young ? { x: animals[parent].position.x, z: animals[parent].position.z, near: 1.4, far: 3.2 }
        : leader && !first ? { x: leader.x, z: leader.z, near: species.spread[0], far: species.spread[1] } : undefined

      // Prefer the species' habitat near its group, then any open ground near it, then the same two anywhere.
      const spot: Spot = (wanted && (find(fits(species.habitat, 0), wanted) ?? find(fits(open, 0), wanted)))
        ?? (ring && (find(fits(species.habitat, 0), ring) ?? find(fits(open, 0), ring)))
        ?? find(fits(species.habitat, species.apart))
        ?? find(fits(open, species.apart / 2))
        ?? find(fits(open, 0))
        ?? find(sample => dry(sample))
        ?? lastResort()
      if (first) {
        leader = spot
        if (species.burrow) {
          // A rabbit's burrow is a few steps from where the pair starts. A fox's den is where the fox is.
          const hole = group.type === 'fox' ? spot
            : find((sample, x, z) => dry(sample) && sample.slope < .5 && clear(x, z, 1.2), { x: spot.x, z: spot.z, near: 2, far: 4.5 }) ?? spot
          burrow = burrows.length
          burrows.push({ x: hole.x, y: hole.sample.height, z: hole.z, rotation: rand() * Math.PI * 2, scale: group.type === 'fox' ? 1.5 : 1 })
        }
      }

      // The first deer of a world leads the herd and carries antlers, unless it is a lone doe with a fawn.
      const leads = group.type === 'deer' && !young && !herdLed && (group.adults > 1 || group.young === 0)
      if (leads) herdLed = true
      const isFlying = !!species.flies
      const position = new Vector3(spot.x, spot.sample.height, spot.z)
      if (isFlying) position.y += 4.5 + rand() * 3.5
      if (!young) adults.push(animals.length)
      animals.push({
        type: group.type,
        variant: young ? 'young' : leads ? 'leader' : 'adult',
        position,
        rotation: rand() * Math.PI * 2,
        scale: young ? animals[parent].scale * (YOUNG_SIZE + rand() * .08) : species.scale(rand, group.type === 'deer' ? leads : first),
        isFlying,
        group: groupIndex,
        parent,
        burrow,
      })
    }
  })

  // The stick lies a few steps from the first trailhead, where a visitor on foot comes across it.
  const start = perches[0] ?? animals[0]?.position ?? { x: 0, z: 0 }
  const lying = find((sample, x, z) => dry(sample) && sample.slope < .4 && clear(x, z, 1.5), { x: start.x, z: start.z, near: 3, far: 7 })
    ?? { x: start.x + 3, z: start.z + 2 }
  return { animals, burrows, stick: { x: lying.x, z: lying.z, rotation: rand() * Math.PI * 2 } }
}

/** Where every animal starts. See `placeFauna`, which also places their burrows and the stick. */
export const placeAnimals = (isMobile: boolean) => placeFauna(isMobile).animals
