// The story places of a world: small scenes that suggest who was here before the visitor. This module plans where
// they stand. It imports nothing from the scene, so the worker can run it as part of the bake.
//
// Azimuths are in radians, measured from -z and turning toward +x. Distances and heights are in world units.
import type { TerrainSample } from './terrainField.ts'
import { mulberry32 } from './terrainNoise.ts'

/** What stands at a story place. sceneryModels.ts has the model of each kind. */
export type FeatureKind =
  | 'ruin' | 'bridge' | 'wreck' | 'garden' | 'hives' | 'ring' | 'lantern' | 'tower' | 'cave'
  | 'falls' | 'icefall' | 'arch' | 'hoodoos' | 'bergs'

/** A story place: where it stands, which way it faces, and how much room it takes. */
export interface Feature {
  kind: FeatureKind
  /** Name shown on the trail map. */
  label: string
  x: number
  z: number
  /** Azimuth that the front of the model faces. */
  heading: number
  /** Radius that a walker, the trees, and the grass keep out of. Zero for a place that can be walked through. */
  radius: number
  /** Whether the trail map marks the place. */
  mapped: boolean
  /** The length of a bridge, or the run of a fall from its foot at the waterline to its lip. */
  span?: number
}

/** What the planner reads of the world. worldLayout.ts builds it from the baked grid and the outer rings. */
export interface FeatureGround {
  kind: number
  seed: number
  /** Level of the water sheet. */
  water: number
  /** Half the side of the sculpted square and of the walkable land. */
  half: number
  reach: number
  /** Height and surface masks anywhere on the walkable land. */
  sample: (x: number, z: number) => TerrainSample
  height: (x: number, z: number) => number
  /** Where a visitor arrives at each landmark and where the landmark stands, with its heading in radians. */
  sites: { kind: string; x: number; z: number; px: number; pz: number; heading: number }[]
  /** Small bodies of water that the generator shaped. A fall is looked for beside them first. */
  pools: { x: number; z: number }[]
  /** Stream crossings that the generator raised a causeway for. */
  crossings: { x: number; z: number; heading: number; length: number }[]
  /** A point that the fronts of buildings face: the middle of the main water. */
  focus: { x: number; z: number }
}

interface Spot extends TerrainSample { x: number; z: number; outside: boolean }

// What each kind of world can hold, and how likely a world is to have each place. The first entry is the forest
// lake, the second the desert, and the third the glacier. A kind without an entry has no story places.
type Rule = 'ruin' | 'hives' | 'ring' | 'tower' | 'shore' | 'flats' | 'cave' | 'bergs'
interface Plan { kind: FeatureKind; rule: Rule; label: string; chance: number; radius: number }
const PLANS: Plan[][] = [
  [
    { kind: 'ruin', rule: 'ruin', label: 'Ruined chapel, roof long gone', chance: .7, radius: 3.5 },
    { kind: 'tower', rule: 'tower', label: 'Watchtower, above the valley', chance: .6, radius: 1.7 },
    { kind: 'wreck', rule: 'shore', label: 'Wrecked boat, on the shore', chance: .6, radius: 2.3 },
    { kind: 'cave', rule: 'cave', label: 'Cave mouth, in the hillside', chance: .65, radius: 0 },
    { kind: 'hives', rule: 'hives', label: 'Beehives, in the meadow', chance: .7, radius: 1.8 },
    { kind: 'ring', rule: 'ring', label: 'Mushroom ring, under the trees', chance: .75, radius: 0 },
  ],
  [
    { kind: 'arch', rule: 'flats', label: 'Rock arch, on the red flats', chance: .75, radius: 0 },
    { kind: 'ruin', rule: 'ruin', label: 'Adobe ruin, walls half standing', chance: .7, radius: 3.5 },
    { kind: 'hoodoos', rule: 'flats', label: 'Hoodoos, a stand of rock spires', chance: .8, radius: 2.4 },
    { kind: 'tower', rule: 'tower', label: 'Watchtower, on the high ground', chance: .55, radius: 1.7 },
    { kind: 'wreck', rule: 'flats', label: 'Ship in the sand, far from any sea', chance: .5, radius: 2.3 },
    { kind: 'cave', rule: 'cave', label: 'Cave mouth, in the canyon wall', chance: .65, radius: 0 },
    { kind: 'hoodoos', rule: 'flats', label: 'Hoodoos, a stand of rock spires', chance: .5, radius: 2.4 },
  ],
  [
    { kind: 'wreck', rule: 'shore', label: 'Shipwreck, on the inlet shore', chance: .7, radius: 2.3 },
    { kind: 'tower', rule: 'tower', label: 'Beacon tower, over the pass', chance: .65, radius: 1.7 },
    { kind: 'bergs', rule: 'bergs', label: 'Icebergs, adrift in the inlet', chance: .85, radius: 2.2 },
    { kind: 'ruin', rule: 'ruin', label: 'Stone shelter, left to the snow', chance: .6, radius: 3.5 },
    { kind: 'cave', rule: 'cave', label: 'Cave mouth, under the massif', chance: .65, radius: 0 },
    { kind: 'bergs', rule: 'bergs', label: 'Icebergs, adrift in the inlet', chance: .5, radius: 2.2 },
  ],
]
// The note for the places that every kind of world can have.
const LABELS = {
  bridge: 'Stone bridge, over the stream',
  falls: 'Waterfall, into the pool',
  icefall: 'Icefall, frozen on the headwall',
  garden: 'Kitchen garden, beside the hut',
  lantern: 'Lanterns, along the path',
}

/** Story places keep this far from each other and from the landmarks. */
const SPACING = 26
const SITE_ROOM = 17
const TAU = Math.PI * 2

/** Plan the story places of a world. The same world always gets the same places. */
export function planFeatures(ground: FeatureGround): Feature[] {
  const { water, half, reach, sample, height, sites, focus } = ground
  const rng = mulberry32(Math.imul(ground.seed | 0, 0x3c6ef372) ^ Math.imul(ground.kind + 3, 0x1b873593))
  const features: Feature[] = []
  const facing = (x: number, z: number, to: { x: number; z: number }) => Math.atan2(to.x - x, -(to.z - z))
  const clear = (x: number, z: number, room = SPACING) =>
    features.every(other => other.kind === 'lantern' || Math.hypot(other.x - x, other.z - z) >= room)
    && sites.every(site => Math.hypot(site.x - x, site.z - z) >= SITE_ROOM && Math.hypot(site.px - x, site.pz - z) >= SITE_ROOM)
  const add = (kind: FeatureKind, label: string, x: number, z: number, heading: number, radius: number, mapped = true, span?: number) =>
    features.push({ kind, label, x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100, heading, radius, mapped, span })

  // The crossings come first, because the generator already built their ground.
  for (const crossing of ground.crossings) add('bridge', LABELS.bridge, crossing.x, crossing.z, crossing.heading, 0, true, crossing.length)

  // A fall runs down the steepest wall that stands over water, and a wall beside a shaped pool is preferred.
  const inside = half - 8
  let fall: { x: number; z: number; heading: number; span: number; score: number } | undefined
  for (let z = -inside; z <= inside; z += 3) {
    for (let x = -inside; x <= inside; x += 3) {
      if (height(x, z) > water - .25) continue
      if (ground.crossings.some(crossing => Math.hypot(crossing.x - x, crossing.z - z) < 13)) continue
      for (let k = 0; k < 12; k++) {
        const heading = k * TAU / 12
        const dx = Math.sin(heading), dz = -Math.cos(heading)
        if (height(x + dx * 2.2, z + dz * 2.2) < water + .1) continue
        const lip = Math.max(height(x + dx * 7, z + dz * 7), height(x + dx * 9, z + dz * 9))
        if (lip - water < 4 || height(x + dx * 4.5, z + dz * 4.5) < water + .8) continue
        if (Math.max(Math.abs(x + dx * 9), Math.abs(z + dz * 9)) > inside) continue
        const beside = ground.pools.some(pool => Math.hypot(pool.x - x, pool.z - z) < 15) ? 5 : 0
        const score = Math.min(lip - water, 10) + beside + rng() * 2
        if (!fall || score > fall.score) {
          // The run ends where the wall levels off.
          let span = 7
          while (span < 12 && height(x + dx * (span + 1.5), z + dz * (span + 1.5)) - height(x + dx * span, z + dz * span) > .6) span += 1
          fall = { x, z, heading, span, score }
        }
      }
    }
  }
  if (fall && rng() < .85) {
    // Step back from the wall to the last water, so the foot of the fall stands in its pool.
    add(ground.kind === 2 ? 'icefall' : 'falls', ground.kind === 2 ? LABELS.icefall : LABELS.falls,
      fall.x + Math.sin(fall.heading) * .8, fall.z - Math.cos(fall.heading) * .8, fall.heading, 0, true, fall.span)
  }

  // Candidate ground on a jittered lattice over the walkable land, and open water for the things that float.
  const spots: Spot[] = []
  const deep: { x: number; z: number }[] = []
  const limit = reach - 14
  for (let z = -limit; z <= limit; z += 5) {
    for (let x = -limit; x <= limit; x += 5) {
      const px = x + (rng() - .5) * 3, pz = z + (rng() - .5) * 3
      const h = height(px, pz)
      if (h < water - 2.2) deep.push({ x: px, z: pz })
      if (h < water + .12) continue
      spots.push({ ...sample(px, pz), x: px, z: pz, outside: Math.max(Math.abs(px), Math.abs(pz)) > half })
    }
  }
  // Whether water lies within `far` units of a point, looked for along eight directions.
  const nearWater = (x: number, z: number, far: number) => {
    for (let k = 0; k < 8; k++) {
      for (let d = far * .5; d <= far; d += far * .5) {
        if (height(x + Math.sin(k * TAU / 8) * d, z - Math.cos(k * TAU / 8) * d) < water) return true
      }
    }
    return false
  }
  // The azimuth of the steepest way down from a point.
  const downhill = (x: number, z: number) =>
    Math.atan2(height(x - 2, z) - height(x + 2, z), -(height(x, z - 2) - height(x, z + 2)))
  const level = (spot: Spot, most: number) => spot.slope < most && spot.height > water + .6
  const rules: Record<Rule, (spot: Spot) => number> = {
    ruin: spot => (level(spot, .17) && spot.height > 1.4 && spot.height < 12
      ? Math.min(spot.height, 9) * .25 + spot.meadow : -Infinity),
    tower: spot => (level(spot, .22) && spot.height > 4.5 ? Math.min(spot.height, 11) * .3 : -Infinity),
    hives: spot => (level(spot, .2) && spot.meadow > .45 && spot.height < 7 ? spot.meadow * 2 : -Infinity),
    ring: spot => (level(spot, .25) && spot.forest > .6 && spot.height < 8 ? spot.forest * 2 : -Infinity),
    shore: spot => (spot.height > water + .2 && spot.height < water + 1.2 && spot.slope < .3 ? 1 : -Infinity),
    flats: spot => (level(spot, .11) && spot.height > 2.6 && spot.height < 7 && spot.moisture < .42 ? 1 : -Infinity),
    cave: spot => (spot.slope > .5 && spot.height > water + 1.5 && spot.height < 11 ? spot.slope : -Infinity),
    bergs: () => -Infinity,
  }

  for (const plan of PLANS[ground.kind] ?? []) {
    if (rng() >= plan.chance) continue
    if (plan.rule === 'bergs') {
      const open = deep.filter(spot => clear(spot.x, spot.z, 20) && Math.max(Math.abs(spot.x), Math.abs(spot.z)) < half + 20)
      const spot = open[Math.floor(rng() * open.length)]
      if (spot) add(plan.kind, plan.label, spot.x, spot.z, rng() * TAU, plan.radius)
      continue
    }
    // Each place is drawn for the valley or for the land around it, so a world spreads its places over both.
    const outward = rng() < .5
    const ranked = spots.map(spot => ({ spot, score: rules[plan.rule](spot) + rng() * 2.5 + (spot.outside === outward ? 3 : 0) }))
      .filter(entry => entry.score > -Infinity).sort((a, b) => b.score - a.score)
    for (const { spot } of ranked.slice(0, 60)) {
      if (!clear(spot.x, spot.z)) continue
      let heading = facing(spot.x, spot.z, focus) + (rng() - .5) * .8
      if (plan.rule === 'shore') {
        if (!nearWater(spot.x, spot.z, 4.5)) continue
        // A hull lies along the shore, across the fall of the beach.
        heading = downhill(spot.x, spot.z) + Math.PI / 2
      } else if (plan.rule === 'cave') {
        // The mouth opens at the foot of a wall: steep behind it and walkable ground in front.
        heading = downhill(spot.x, spot.z)
        const fx = spot.x + Math.sin(heading) * 4, fz = spot.z - Math.cos(heading) * 4
        const front = height(fx, fz)
        if (front < water + .4 || spot.height - front > 3.2 || height(spot.x - Math.sin(heading) * 3, spot.z + Math.cos(heading) * 3) - spot.height < 1.6) continue
      } else if (nearWater(spot.x, spot.z, plan.radius + 3)) continue
      add(plan.kind, plan.label, spot.x, spot.z, heading, plan.radius)
      break
    }
  }

  // A garden to the side of the hut, and lanterns along the last steps of the walk to it.
  const dry = (x: number, z: number, base: number, step = .8) => {
    const h = height(x, z)
    return h > water + .4 && Math.abs(h - base) < step
  }
  const hut = sites.find(site => site.kind === 'hut')
  if (hut) {
    const fx = Math.sin(hut.heading), fz = -Math.cos(hut.heading), rx = Math.cos(hut.heading), rz = Math.sin(hut.heading)
    const base = height(hut.x, hut.z)
    if (rng() < .8) {
      for (const side of rng() < .5 ? [1, -1] : [-1, 1]) {
        const x = hut.x + rx * side * 6.4 + fx * .6, z = hut.z + rz * side * 6.4 + fz * .6
        const corners = [[2.6, 1.9], [2.6, -1.9], [-2.6, 1.9], [-2.6, -1.9], [3.3, -1.3]]
        if (!corners.every(([a, b]) => dry(x + rx * a - fx * b, z + rz * a - fz * b, base))) continue
        if (features.some(other => Math.hypot(other.x - x, other.z - z) < 7)) continue
        add('garden', LABELS.garden, x, z, hut.heading + Math.PI, 2.9)
        break
      }
    }
    if (rng() < .8) {
      let first = true
      for (let k = 0; k < 4; k++) {
        const back = 1.5 + k * 4.4, side = k % 2 ? 1.7 : -1.7
        const x = hut.px - fx * back + rx * side, z = hut.pz - fz * back + rz * side
        if (!dry(x, z, height(hut.px, hut.pz), 1.6)) continue
        if (features.some(other => other.radius > 0 && Math.hypot(other.x - x, other.z - z) < other.radius + 1)) continue
        // The arm of a lantern reaches to the left of its heading, so a post on either side hangs its lamp over the path.
        add('lantern', LABELS.lantern, x, z, hut.heading + (side > 0 ? 0 : Math.PI), .25, first)
        first = false
      }
    }
  }
  return features
}
