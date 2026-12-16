// The continuous shape of a world: one function of (x, z) per world that covers the playable square and the
// country around it. The grid, the outer rings, and every placement sample this function, so a ridge, a river, or
// the inlet keeps its course across the edge of the square.
//
// World axes: x and z span the ground and y is up. Azimuths are in radians, measured from -z and turning toward
// +x, which matches the camera headings. Distances and heights are in world units.
import { atmosphereFor } from './atmosphere.ts'
import {
  clamp, lerp, mulberry32, noise2, remapNoise, saturate, smoothMax, smoothMin, smoothstep, wrapAngle,
} from './terrainNoise.ts'
import { WATER_LEVEL, type World } from './worlds.ts'

/** Side length of the playable square, centred on the origin. */
export const TERRAIN_WORLD_SIZE = 216
export const TERRAIN_HALF_SIZE = TERRAIN_WORLD_SIZE * 0.5
const HALF = TERRAIN_HALF_SIZE
const TAU = Math.PI * 2
// Positions inside the square are drawn on a 72-unit half-width and multiplied by this, so the places of a world
// spread over the whole square. The sizes of the places themselves are in world units.
const SPREAD = HALF / 72

/** A position on the ground and the azimuth to face there. */
export interface Waypoint { x: number; z: number; heading: number }

/**
 * A spot that the generator shaped for a landmark. A `pool` is a small body of water and a `bank` is a point on
 * the main water, and a landmark stands on the shore beside either. A `rise` is high ground with a level top, and
 * `ground` is open, level land.
 */
export interface Place { role: 'pool' | 'bank' | 'rise' | 'ground'; x: number; z: number }

export interface WorldField {
  /**
   * Write height, moisture, drainage, and meadow at a world position into `out[o]` to `out[o + 3]`. Height is in
   * world units and the other three are 0..1 masks. Moisture is how wet the soil is. Drainage is 1 in a water
   * body or a channel and fades over its banks. Meadow marks open ground: grass at Cedar Lake, scrub flats at
   * Copper Bend, and snowfields at Glacier Pass.
   */
  sample(x: number, z: number, out: Float32Array | number[], o: number): void
  /** Azimuth of the centre of the wide low gap in the surrounding ranges. */
  gap: number
  /** Where the generator put the main water body, the signature high point, and a reach of the main channel. */
  water: { x: number; z: number }
  landmark: { x: number; z: number }
  channel: Waypoint
  /** A point in the water body that the shore perch should face. */
  shore: { x: number; z: number }
  /** The high ground that was shaped for the overlook perch. */
  overlook: { x: number; z: number }
  /** Three more places, in the order that worldLayout.ts lists the landmarks of the kind. */
  places: Place[]
}

// Seeded offsets that give every noise layer of a world its own region of the lattice.
function offsets(rng: () => number, count: number) {
  return Array.from({ length: count }, () => rng() * 2048)
}

/**
 * The value below which `fraction` of the playable square falls, estimated on a coarse lattice. The generators
 * use it to size a feature to a share of the map, for example the offset that puts a fifth of the square inside
 * the lake.
 */
function quantile(fraction: number, value: (x: number, z: number) => number) {
  const n = 48
  const values = new Float32Array(n * n)
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      values[j * n + i] = value((i + .5) / n * TERRAIN_WORLD_SIZE - HALF, (j + .5) / n * TERRAIN_WORLD_SIZE - HALF)
    }
  }
  values.sort()
  return values[clamp(Math.round(fraction * n * n), 0, n * n - 1)]
}

/**
 * Height from the land height and the signed distance to the waterline, which is negative in the water. The
 * waterline sits exactly where the distance is zero. The bed drops toward `depth` below the water, and the land
 * within `band` units of the shore eases down to a beach.
 */
function shoreline(land: number, distance: number, band: number, depth: number) {
  if (distance <= 0) return WATER_LEVEL - depth * (1 - Math.exp(distance / (depth * 1.6)))
  const beach = WATER_LEVEL + Math.min(distance, 8) * .17
  return lerp(beach, land, smoothstep(.4, band, distance))
}

interface Ellipse { x: number; z: number; a: number; b: number; cos: number; sin: number }

const ellipse = (x: number, z: number, a: number, b: number, turn: number): Ellipse =>
  ({ x, z, a, b, cos: Math.cos(turn), sin: Math.sin(turn) })

// First-order signed distance to the rim of an ellipse, negative inside. It is accurate near the rim, which is
// where the shorelines and cliffs are drawn.
function ellipseDistance(e: Ellipse, x: number, z: number) {
  const dx = x - e.x
  const dz = z - e.z
  const px = (dx * e.cos + dz * e.sin) / e.a
  const pz = (dz * e.cos - dx * e.sin) / e.b
  const k = Math.hypot(px, pz)
  if (k < 1e-3) return -Math.min(e.a, e.b)
  return (k - 1) * k / Math.hypot(px / e.a, pz / e.b)
}

// A meandering centre line that starts at (x, z) and runs along the unit direction (ux, uz). The two sine terms
// are the meander. `ease` is the distance over which the meander grows from zero, so a channel can leave a fixed
// point such as the middle of a lake.
interface Channel {
  x: number; z: number; ux: number; uz: number
  a1: number; k1: number; p1: number; a2: number; k2: number; p2: number; ease: number
}

function channel(x: number, z: number, azimuth: number, rng: () => number,
  reach: [number, number], wavelength: [number, number], ease = 0): Channel {
  return {
    x, z, ux: Math.sin(azimuth), uz: -Math.cos(azimuth),
    a1: lerp(reach[0], reach[1], rng()), k1: TAU / lerp(wavelength[0], wavelength[1], rng()), p1: rng() * TAU,
    a2: lerp(reach[0], reach[1], rng()) * .3, k2: TAU / (lerp(wavelength[0], wavelength[1], rng()) * .43), p2: rng() * TAU,
    ease,
  }
}

// channelDistance leaves the distance along the centre line here, so the hot path allocates nothing.
let channelAlong = 0

/** Distance from a point to the centre line of a channel, measured across the flow. */
function channelDistance(c: Channel, x: number, z: number) {
  const dx = x - c.x
  const dz = z - c.z
  const along = dx * c.ux + dz * c.uz
  channelAlong = along
  const ease = c.ease ? smoothstep(0, c.ease, along) : 1
  const s1 = along * c.k1 + c.p1
  const s2 = along * c.k2 + c.p2
  const offset = (c.a1 * Math.sin(s1) + c.a2 * Math.sin(s2)) * ease
  const slope = (c.a1 * c.k1 * Math.cos(s1) + c.a2 * c.k2 * Math.cos(s2)) * ease
  const across = dz * c.ux - dx * c.uz - offset
  // Dividing by the length of the tangent turns the offset across the axis into a distance across the flow.
  return Math.abs(across) / Math.sqrt(1 + slope * slope)
}

/**
 * Whether a point is within `reach` of a channel's centre line, judged from the straight axis and the largest
 * meander. It costs a few multiplications, so the generators use it to skip channelDistance far from a stream. The
 * distance along the axis is left in channelAlong.
 */
function channelNear(c: Channel, x: number, z: number, reach: number) {
  const dx = x - c.x
  const dz = z - c.z
  channelAlong = dx * c.ux + dz * c.uz
  return Math.abs(dz * c.ux - dx * c.uz) <= c.a1 + c.a2 + reach
}

/** The point on a channel's centre line at a distance along its axis, and the azimuth of the flow there. */
function channelPoint(c: Channel, along: number): Waypoint {
  const ease = c.ease ? smoothstep(0, c.ease, along) : 1
  const s1 = along * c.k1 + c.p1
  const s2 = along * c.k2 + c.p2
  const offset = (c.a1 * Math.sin(s1) + c.a2 * Math.sin(s2)) * ease
  const slope = (c.a1 * c.k1 * Math.cos(s1) + c.a2 * c.k2 * Math.cos(s2)) * ease
  return {
    x: c.x + c.ux * along - c.uz * offset,
    z: c.z + c.uz * along + c.ux * offset,
    heading: Math.atan2(c.ux - c.uz * slope, -(c.uz + c.ux * slope)),
  }
}

// The first waypoint that lies well inside the square, or the last one when none does. The cameras that follow a
// channel need a reach of it that the visitor can see.
function firstInside(waypoints: Waypoint[]) {
  const inner = HALF - 22
  return waypoints.find(point => Math.abs(point.x) < inner && Math.abs(point.z) < inner) ?? waypoints[waypoints.length - 1]
}

// The ranges around the valley, as a gain on their height by azimuth from the origin. One wide gap near the sun
// drops to zero so low light reaches the valley floor, and each pass lowers the crest part of the way. The gap is
// level over the inner 55 percent of its half-width, which keeps the sun clear of its shoulders.
function createRanges(sunAzimuth: number, rng: () => number, passes: number) {
  const gap = sunAzimuth + (rng() - .5) * .32
  const centre = [gap]
  const half = [.8 + rng() * .12]
  const depth = [1]
  for (let i = 0; i < passes; i++) {
    const turn = passes === 1 ? (rng() - .5) * 1.7 : (i ? 1 : -1) * (.6 + rng() * .5)
    centre.push(gap + Math.PI + turn)
    half.push(.24 + rng() * .08)
    depth.push(.42 + rng() * .2)
  }
  return {
    gap,
    gain(x: number, z: number) {
      const azimuth = Math.atan2(x, -z)
      let gain = 1
      for (let i = 0; i < centre.length; i++) {
        const u = Math.abs(wrapAngle(azimuth - centre[i])) / half[i]
        if (u < 1) gain *= 1 - depth[i] * (1 - smoothstep(.55, 1, u))
      }
      return gain
    },
  }
}

// Cedar Lake: rolling lowland around one lake that sits off centre, with an island or a peninsula, a feeder
// creek that comes down from a pond in the hills, and an outlet that leaves through the sun gap. A stone rise and
// a bald knoll stand over two glades. Forested hills rise toward the edge of the square and become mountains
// beyond it.
function cedarLake(sunAzimuth: number, rng: () => number): WorldField {
  const o = offsets(rng, 34)
  const ranges = createRanges(sunAzimuth, rng, 1)
  // The melody ridge is raised along the line z = -27, between x = -47 and x = 47.
  const onRidge = (x: number, z: number) => Math.abs(z + 27) < 17 && Math.abs(x) < 52

  // Keep the middle of the lake well south of the melody ridge.
  let lakeX = 0
  let lakeZ = 18
  for (let tries = 0; tries < 16; tries++) {
    const azimuth = rng() * TAU
    const reach = (5 + rng() * 25) * SPREAD
    lakeX = Math.sin(azimuth) * reach
    lakeZ = -Math.cos(azimuth) * reach
    if (lakeZ > 2) break
  }
  if (lakeZ <= 2) lakeZ = 2 - lakeZ

  // The lake is a union of two to four ellipses with a noisy rim.
  const turn = rng() * Math.PI
  const lobes = [ellipse(lakeX, lakeZ, 16 + rng() * 11, 10 + rng() * 7, turn)]
  const lobeCount = 2 + Math.floor(rng() * 3)
  for (let i = 1; i < lobeCount; i++) {
    const side = turn + (i % 2 ? 0 : Math.PI) + (rng() - .5) * 1.7
    const reach = lobes[0].a * (.75 + rng() * .5)
    lobes.push(ellipse(lakeX + Math.cos(side) * reach, lakeZ + Math.sin(side) * reach,
      8 + rng() * 9, 6 + rng() * 6, rng() * Math.PI))
  }
  const rimNoise = (x: number, z: number) =>
    noise2(x * .043 + o[0], z * .043 + o[1]) * 4.2 + noise2(x * .105 + o[2], z * .105 + o[3]) * 1.3
  const lobeDistance = (x: number, z: number) => {
    let d = ellipseDistance(lobes[0], x, z)
    for (let i = 1; i < lobes.length; i++) d = smoothMin(d, ellipseDistance(lobes[i], x, z), 6)
    return d
  }

  // An island stands inside the main lobe, and a peninsula reaches in from the far bank. A world has one or both.
  const feature = rng()
  const hasIsland = feature < .65
  const hasPeninsula = feature > .45
  const islandTurn = rng() * TAU
  const islandX = lakeX + Math.cos(islandTurn) * lobes[0].a * .4
  const islandZ = lakeZ + Math.sin(islandTurn) * lobes[0].b * .4
  const islandRadius = 4.5 + rng() * 3
  const islandHeight = 2.6 + rng() * 2.4
  const spitTurn = islandTurn + Math.PI + (rng() - .5) * 1.2
  const spitReach = Math.max(lobes[0].a, lobes[0].b) + 16
  const spitTip = .12 + rng() * .25
  const spitX = lakeX + Math.cos(spitTurn) * spitReach
  const spitZ = lakeZ + Math.sin(spitTurn) * spitReach
  const spitLength = spitReach * (1 - spitTip)
  // Distance to the spine of the peninsula, minus a radius that tapers toward the tip.
  const spitDistance = (x: number, z: number) => {
    const along = clamp(-((x - spitX) * Math.cos(spitTurn) + (z - spitZ) * Math.sin(spitTurn)), 0, spitLength)
    const px = spitX - Math.cos(spitTurn) * along
    const pz = spitZ - Math.sin(spitTurn) * along
    return Math.hypot(x - px, z - pz) - lerp(5.2, 2.6, along / spitLength)
  }

  // Grow or shrink the lobes until the lake covers its share of the square. The pond and the two streams add
  // about a fifth of that share.
  const share = .07 + rng() * .045
  const grow = quantile(share, (x, z) => {
    if (hasIsland && Math.hypot(x - islandX, z - islandZ) < islandRadius) return Infinity
    if (hasPeninsula && spitDistance(x, z) < 0) return Infinity
    return lobeDistance(x, z) + rimNoise(x, z)
  })
  const lakeReach = Math.max(lobes[0].a, lobes[0].b) + grow
  // Beyond this distance from the middle of the lake, the shore is too far away to shape the land.
  const lakeBound = 52 + grow + Math.max(...lobes.map(lobe => Math.hypot(lobe.x - lakeX, lobe.z - lakeZ) + lobe.a))

  // The outlet runs from the middle of the lake out through the sun gap. The creek comes in from the other side,
  // on the bank that leaves its pond the most room inside the square.
  const gapX = Math.sin(ranges.gap) * 420
  const gapZ = -Math.cos(ranges.gap) * 420
  const outletAzimuth = Math.atan2(gapX - lakeX, -(gapZ - lakeZ))
  const outlet = channel(lakeX, lakeZ, outletAzimuth, rng, [6, 11], [72, 105], 46)
  const creekTurn = .35 + rng() * .85
  const room = (azimuth: number) => {
    const x = lakeX + Math.sin(azimuth) * (lakeReach + 52)
    const z = lakeZ - Math.cos(azimuth) * (lakeReach + 52)
    return Math.max(Math.abs(x), Math.abs(z)) + (onRidge(x, z) ? 30 : 0)
  }
  const creekAzimuth = outletAzimuth + Math.PI
    + (room(outletAzimuth + Math.PI - creekTurn) < room(outletAzimuth + Math.PI + creekTurn) ? -1 : 1) * creekTurn
  const creek = channel(lakeX, lakeZ, creekAzimuth, rng, [5, 9], [58, 90], 40)

  // The heron pond is the head of the creek: far enough up it to be a place of its own, and inside the square.
  let pondAlong = lakeReach + 38 + rng() * 34
  let pondAt = channelPoint(creek, pondAlong)
  while (pondAlong > lakeReach + 26 && Math.max(Math.abs(pondAt.x), Math.abs(pondAt.z)) > HALF - 30) {
    pondAlong -= 4
    pondAt = channelPoint(creek, pondAlong)
  }
  const pond = ellipse(pondAt.x, pondAt.z, 8.5 + rng() * 3.5, 6 + rng() * 2.5,
    Math.atan2(-Math.cos(pondAt.heading), Math.sin(pondAt.heading)))
  // The creek holds water up to the pond. Above it the valley climbs out of the water table as a dry ravine.
  const creekWet = pondAlong + 14

  // The marsh spreads along one bank, turned away from the creek mouth and the outlet.
  const marshAzimuth = outletAzimuth + (rng() < .5 ? -1 : 1) * (1.1 + rng() * .7)

  const waterDistance = (x: number, z: number) => {
    let d = lobeDistance(x, z) - grow
    if (d < 36) d += rimNoise(x, z)
    return Math.min(d, ellipseDistance(pond, x, z))
  }
  const nearStream = (x: number, z: number, reach: number) =>
    channelDistance(outlet, x, z) < reach + 2 || channelDistance(creek, x, z) < reach

  // The stone rise stands back from the water, out of the sun gap, and off the melody ridge where it can.
  let hillX = 60
  let hillZ = 45
  let best = -Infinity
  for (let tries = 0; tries < 28; tries++) {
    const azimuth = rng() * TAU
    const reach = (30 + rng() * 22) * SPREAD
    const x = clamp(Math.sin(azimuth) * reach, 30 - HALF, HALF - 30)
    const z = clamp(-Math.cos(azimuth) * reach, 30 - HALF, HALF - 30)
    const score = Math.min(waterDistance(x, z), 34)
      - (Math.abs(wrapAngle(azimuth - ranges.gap)) < .75 ? 16 : 0)
      - (onRidge(x, z) ? 9 : 0)
      - (nearStream(x, z, 20) ? 12 : 0)
      + rng() * 5
    if (score > best) { best = score; hillX = x; hillZ = z }
  }
  // Its long axis points at the lake, and the crown stands at the far end, so the table looks down the valley.
  const hillTurn = Math.atan2(lakeZ - hillZ, lakeX - hillX)
  const hill = ellipse(hillX, hillZ, 18 + rng() * 5, 12.5 + rng() * 3, hillTurn)
  const hillHeight = 6 + rng() * 1.6
  const crownX = hillX - Math.cos(hillTurn) * hill.a * .45
  const crownZ = hillZ - Math.sin(hillTurn) * hill.a * .45
  const crownRadius = 6 + rng() * 2
  const crownHeight = 4.5 + rng() * 2.5

  // The bald knoll is a second, rounder height with a grassy top, well away from the stone rise.
  let knollX = -hillX
  let knollZ = -hillZ
  best = -Infinity
  for (let tries = 0; tries < 32; tries++) {
    const x = (rng() - .5) * 2 * (HALF - 36)
    const z = (rng() - .5) * 2 * (HALF - 36)
    const score = Math.min(waterDistance(x, z), 30) + Math.min(Math.hypot(x - hillX, z - hillZ), 76) * .5
      - (Math.abs(wrapAngle(Math.atan2(x, -z) - ranges.gap)) < .6 && Math.hypot(x, z) > 50 ? 12 : 0)
      - (onRidge(x, z) ? 9 : 0)
      - (nearStream(x, z, 24) ? 12 : 0)
      + rng() * 5
    if (score > best) { best = score; knollX = x; knollZ = z }
  }
  const knollRadius = 22 + rng() * 5
  const knollHeight = 6 + rng() * 2

  // Two glades of open grass, clear of the water, the two heights, and each other. The camp stands in the first
  // and the cabin in the second.
  const glades: { x: number; z: number; radius: number }[] = []
  for (let g = 0; g < 2; g++) {
    let gladeX = g ? 45 : -45
    let gladeZ = 45
    best = -Infinity
    for (let tries = 0; tries < 30; tries++) {
      const x = (rng() - .5) * 2 * (HALF - 34)
      const z = (rng() - .5) * 2 * (HALF - 34)
      const score = Math.min(waterDistance(x, z), 26)
        + Math.min(Math.hypot(x - hillX, z - hillZ), 44) * .5 + Math.min(Math.hypot(x - knollX, z - knollZ), 44) * .5
        + (g ? Math.min(Math.hypot(x - glades[0].x, z - glades[0].z), 64) * .6 : 0)
        - (nearStream(x, z, 12) ? 14 : 0) + rng() * 5
      if (score > best) { best = score; gladeX = x; gladeZ = z }
    }
    glades.push({ x: gladeX, z: gladeZ, radius: 15 + rng() * 5 })
  }

  return {
    gap: ranges.gap,
    water: { x: lakeX, z: lakeZ },
    landmark: { x: crownX, z: crownZ },
    channel: firstInside([
      ...[14, 6, -2].map(past => channelPoint(creek, lakeReach + past)),
      channelPoint(outlet, lakeReach + 8),
      { x: lakeX, z: lakeZ, heading: creekAzimuth },
    ]),
    shore: { x: lakeX, z: lakeZ },
    overlook: { x: hillX, z: hillZ },
    places: [
      { role: 'pool', x: pond.x, z: pond.z },
      { role: 'rise', x: knollX, z: knollZ },
      { role: 'ground', x: glades[1].x, z: glades[1].z },
    ],
    sample(x, z, out, i) {
      // Bend the lattice so the hills do not line up with the axes.
      const bendX = noise2(x * .011 + o[4], z * .011 + o[5])
      const bendZ = noise2(x * .011 + o[6], z * .011 + o[7])
      const wx = x + bendX * 10
      const wz = z + bendZ * 10
      const r = Math.hypot(x, z)

      // Rolling lowland, then hills that gather toward the edge of the square.
      // Outside the square the gain of the ranges also thins the hills, so the gap stays low all the way out.
      const gain = r > 79 ? ranges.gain(x, z) : 1
      const regional = noise2(wx * .0085 + o[8], wz * .0085 + o[9])
      const upland = smoothstep(-.05, .6, regional + (r - 88) * .0095) * lerp(1, gain, smoothstep(90, 150, r))
      const crest = 1 - Math.abs(noise2(wx * .027 + o[10], wz * .027 + o[11]))
      let land = 1.7
        + noise2(wx * .017 + o[12], wz * .017 + o[13]) * 2.4
        + noise2(wx * .039 + o[14], wz * .039 + o[15]) * 1.1
        + noise2(x * .09 + o[16], z * .09 + o[17]) * .65
        + noise2(x * .21 + o[30], z * .21 + o[31]) * .22
        + upland * (1.6 + crest * crest * 6.2)

      // The stone rise: steep sides, a level table on top, and a rocky crown at its far end.
      const rise = Math.abs(x - hillX) < hill.a + 3 && Math.abs(z - hillZ) < hill.a + 3
        ? ellipseDistance(hill, x, z) + (crest - .6) * 2.5 : 1
      if (rise < 0) {
        const table = smoothstep(0, .36, -rise / hill.b)
        const crown = 1 - smoothstep(0, 1, Math.hypot(x - crownX, z - crownZ) / crownRadius)
        land = lerp(land, 2.2 + (land - 2.2) * .25, table) + hillHeight * table + crownHeight * crown * (.8 + .3 * crest)
      }
      // The bald knoll: a dome with a level top and sides that a walker can climb from any direction.
      const dome = 1 - smoothstep(.2, 1, Math.hypot(x - knollX, z - knollZ) / knollRadius)
      if (dome > 0) land = lerp(land, 2 + (land - 2) * .35, dome) + knollHeight * dome

      // Foothills and mountains beyond the square, lowered through the gap and the pass. Both envelopes are still
      // zero at the radius where this branch starts.
      if (r > 79 && gain > 0) {
        const span = r * (1 + .15 * bendX)
        const hills = .55 + .45 * noise2(wx * .013 + o[18], wz * .013 + o[19]) + .2 * crest
        const ridge = 1 - Math.abs(noise2(wx * .0066 + o[20], wz * .0066 + o[21]))
        const spur = 1 - Math.abs(noise2(wx * .0155 + o[22], wz * .0155 + o[23]))
        const peaks = (.4 + .6 * ridge * ridge) * (.72 + .28 * spur)
        land += gain * (smoothstep(93, 278, span) * 27 * hills + smoothstep(158, 330, span) * 74 * peaks)
      }
      land = smoothMax(land, .32, 1.2)

      // The creek valley cuts back into the hills and widens upstream.
      const creekAcross = channelNear(creek, x, z, 24) && channelAlong > -12 ? channelDistance(creek, x, z) : 99
      const creekAlong = channelAlong
      let valley = 0
      if (creekAlong > 4 && creekAcross < 99) {
        const width = 7 + Math.min(creekAlong, 110) * .09
        valley = (1 - smoothstep(width * .22, width, creekAcross)) * smoothstep(4, 30, creekAlong)
        const floor = .25 + Math.max(0, creekAlong - creekWet + 8) * .055
        if (land > floor) land -= (land - floor) * valley
      }

      // Signed distance to the waterline: the lake, less the island and the peninsula, plus the pond and the two
      // streams. Far from the lake a large constant stands in for the distance.
      let water = Math.hypot(x - lakeX, z - lakeZ) < lakeBound ? lobeDistance(x, z) - grow : 60
      let rim = 0
      if (water < 36) {
        rim = rimNoise(x, z)
        water += rim
      }
      let mound = 0
      if (hasIsland) {
        const island = Math.hypot(x - islandX, z - islandZ) - islandRadius + rim * .45
        if (island < 6) {
          water = smoothMax(water, -island, 2)
          mound = islandHeight * smoothstep(-.5, islandRadius * .9, -island)
        }
      }
      if (hasPeninsula) {
        const spit = spitDistance(x, z) + rim * .4
        if (spit < 6) {
          water = smoothMax(water, -spit, 2)
          mound = Math.max(mound, 2.4 * smoothstep(-.5, 3.4, -spit))
        }
      }
      const pool = Math.abs(x - pond.x) < pond.a + 34 && Math.abs(z - pond.z) < pond.a + 34 ? ellipseDistance(pond, x, z) : 99
      if (pool < 30) water = smoothMin(water, pool + noise2(x * .105 + o[2], z * .105 + o[3]) * 1.3, 3)
      const outletAcross = channelNear(outlet, x, z, 30) && channelAlong > -12 ? channelDistance(outlet, x, z) : 99
      const outletAlong = channelAlong
      if (outletAlong > -8 && outletAcross < 99) {
        const reach = outletAlong < 0 ? Math.hypot(outletAlong, outletAcross) : outletAcross
        water = smoothMin(water, reach - 1.7 - Math.max(0, outletAlong) * .011, 3)
      }
      if (creekAlong > -8 && creekAlong < creekWet + 12 && creekAcross < 99) {
        const reach = creekAlong < 0 ? Math.hypot(creekAlong, creekAcross) : creekAcross
        water = smoothMin(water, reach - 1.5 + 3.2 * smoothstep(creekWet - 20, creekWet + 10, creekAlong), 3)
      }

      // The marsh is a wide, nearly level bank with hummocks that dip to the waterline.
      let marsh = 0
      if (water < 30 && pool > 30) {
        const bearing = Math.atan2(x - lakeX, -(z - lakeZ))
        marsh = (1 - smoothstep(.45, 1, Math.abs(wrapAngle(bearing - marshAzimuth))))
          * (1 - smoothstep(8, 30, water))
        land = lerp(land, .12 + noise2(x * .13 + o[24], z * .13 + o[25]) * .66, marsh * .9)
      }

      // A glade is level enough to read as a meadow.
      let glade = 0
      for (let g = 0; g < glades.length; g++) {
        glade = Math.max(glade, 1 - smoothstep(.35, 1, Math.hypot(x - glades[g].x, z - glades[g].z) / glades[g].radius))
      }
      if (glade > 0) land = lerp(land, 1.4 + (land - 1.4) * .45, glade)

      // The island and the peninsula rise from their own waterline. Where a stream cuts across one of them the
      // bed is left alone, so no ground comes to rest at the level of the water.
      const band = 9 + 7 * saturate(.5 + bendX)
      let height = shoreline(land, water, band, 4.2)
      if (mound > 0 && water > 0) height = Math.max(height, WATER_LEVEL + mound * saturate(water * .6))

      const drainage = saturate(Math.max(1 - smoothstep(-1.5, 4.5, water), valley * .8))
      const moisture = saturate(.3 + .26 * remapNoise(noise2(wx * .021 + o[26], wz * .021 + o[27]))
        + (1 - smoothstep(0, 24, water)) * .42 + marsh * .3 + valley * .18 - saturate((height - 4) / 22) * .3)
      const open = smoothstep(.1, .5, noise2(wx * .019 + o[28], wz * .019 + o[29]) - upland * .25)
      const meadow = saturate(Math.max(open * (1 - smoothstep(5.5, 10.5, height)), glade, smoothstep(.45, .9, dome))
        * (1 - drainage) * (1 - marsh * .6))

      out[i] = height
      out[i + 1] = moisture
      out[i + 2] = drainage
      out[i + 3] = meadow
    },
  }
}

// Strata at Copper Bend are STRATUM units thick. A potential that rises away from the river is cut into flat
// treads and steep risers, so every mesa and canyon wall steps at the same levels.
const STRATUM = 4
const RISER_START = .58
const RISER_END = .92

function terrace(potential: number) {
  const level = Math.floor(potential)
  const part = potential - level
  const riser = smoothstep(RISER_START, RISER_END, part)
  return level + riser + .06 * part * (1 - riser)
}

// Copper Bend: a winding river in a stepped canyon, an oasis pool in an alcove off the canyon floor, a slot
// canyon that ends in a plunge pool, and flat-topped mesas on the red flats above. Tablelands and far escarpments
// continue the same strata outside.
function copperBend(sunAzimuth: number, rng: () => number): WorldField {
  const o = offsets(rng, 28)
  const ranges = createRanges(sunAzimuth, rng, 2)
  const inside = (point: { x: number; z: number }, margin: number) =>
    Math.max(Math.abs(point.x), Math.abs(point.z)) <= HALF - margin

  // The river crosses the whole map along a random axis that passes near the origin.
  const axis = rng() * TAU
  const shift = (rng() - .5) * 46 * SPREAD
  const river = channel(Math.cos(axis) * shift, Math.sin(axis) * shift, axis, rng, [16, 26], [100, 145])
  const canyonWidth = (x: number, z: number) => 15 + 5.5 * noise2(x * .028 + o[0], z * .028 + o[1])

  // The oasis sits beside the river, a little way along it from the middle of the map.
  const oasisRadius = 7 + rng() * 2.6
  const oasisAlong = (rng() < .5 ? -1 : 1) * (12 + rng() * 34)
  const oasisBank = channelPoint(river, oasisAlong)
  const oasisSide = rng() < .5 ? -1 : 1
  const oasisReach = 17 + oasisRadius
  const oasisX = clamp(oasisBank.x + Math.cos(oasisBank.heading) * oasisSide * oasisReach, 20 - HALF, HALF - 20)
  const oasisZ = clamp(oasisBank.z + Math.sin(oasisBank.heading) * oasisSide * oasisReach, 20 - HALF, HALF - 20)

  // The slot canyon leaves the other bank on the far side of the map from the oasis. A thin stream runs down it
  // from the plunge pool under its headwall.
  const slotMouth = channelPoint(river, -Math.sign(oasisAlong) * (16 + rng() * 30))
  const slot = channel(slotMouth.x, slotMouth.z, slotMouth.heading - oasisSide * (Math.PI / 2 + (rng() - .5) * .7), rng,
    [3, 6.5], [46, 70], 18)
  let slotLength = 46 + rng() * 22
  let plunge = channelPoint(slot, slotLength)
  while (slotLength > 30 && !inside(plunge, 26)) {
    slotLength -= 4
    plunge = channelPoint(slot, slotLength)
  }
  const plungeRadius = 5 + rng() * 1.8
  // Distance to the centre line of the slot between its mouth and the pool.
  const slotDistance = (x: number, z: number) => {
    const across = channelDistance(slot, x, z)
    const along = channelAlong
    return along < 0 ? Math.hypot(along, across) : along > slotLength ? Math.hypot(along - slotLength, across) : across
  }

  // Size the river so the water covers its share of the square.
  const share = .045 + rng() * .03
  const riverWidth = clamp(quantile(share - Math.PI * oasisRadius * oasisRadius / TERRAIN_WORLD_SIZE ** 2,
    (x, z) => channelDistance(river, x, z)), 2.4, 5.8)

  // The landing is the reach of the river that is farthest from the oasis and the slot.
  let landing = channelPoint(river, 0)
  let best = -Infinity
  for (let along = -84; along <= 84; along += 12) {
    const point = channelPoint(river, along)
    if (!inside(point, 34)) continue
    const score = Math.min(Math.hypot(point.x - oasisX, point.z - oasisZ), Math.hypot(point.x - slotMouth.x, point.z - slotMouth.z))
    if (score > best) { best = score; landing = point }
  }

  // Mesas and one tall butte stand on the flats, clear of the canyons, the pools, and each other.
  // `sheer` steepens the wall above the second stratum, which turns the top of a butte into one tall cliff.
  interface Mesa { shape: Ellipse; bench: number; cap: number; reach: number; fray: number; sheer: number }
  const mesas: Mesa[] = []
  const place = (levels: number, bench: number, radius: [number, number], bound: number, sheer = 1,
    prefer?: (x: number, z: number) => number) => {
    let found: Mesa | undefined
    best = -Infinity
    for (let tries = 0; tries < 30; tries++) {
      const x = (rng() - .5) * 2 * bound
      const z = (rng() - .5) * 2 * bound
      const a = lerp(radius[0], radius[1], rng())
      const b = a * (.68 + rng() * .32)
      const clear = Math.min(
        channelDistance(river, x, z) - 21 - a,
        Math.hypot(x - oasisX, z - oasisZ) - oasisRadius - 21 - a,
        slotDistance(x, z) - 13 - a,
        Math.hypot(x - plunge.x, z - plunge.z) - plungeRadius - 17 - a,
        ...mesas.map(m => Math.hypot(x - m.shape.x, z - m.shape.z) - m.reach - a - 7),
      )
      const score = Math.min(clear, 6) + (clear > 0 && prefer ? prefer(x, z) : 0) + rng() * 3
      if (score > best) {
        best = score
        found = { shape: ellipse(x, z, a, b, rng() * Math.PI), bench, cap: levels - .05, reach: a, fray: bench / 6, sheer }
      }
    }
    if (found && best > 0) mesas.push(found)
    return found && best > 0 ? found : undefined
  }
  const butte = place(4, 3.2, [12.5, 14.5], 50 * SPREAD, 3)
    ?? { shape: ellipse(0, 0, 13, 13, 0), bench: 3.2, cap: 3.95, reach: 13, fray: .5, sheer: 3 }
  if (!mesas.length) mesas.push(butte)
  // Two broad, low mesas give the walker tables to stand on. The second keeps its distance from the first.
  const table = place(1, 5.5, [19, 23], 54 * SPREAD) ?? butte
  const farTable = place(1, 5.5, [17, 21], HALF - 30, 1,
    (x, z) => Math.min(Math.hypot(x - table.shape.x, z - table.shape.z), 90) * .09) ?? table
  const mesaCount = 4 + Math.floor(rng() * 4)
  for (let i = 0; i < mesaCount; i++) {
    const levels = rng() < .45 ? 2 : 1
    place(levels, 5 + rng() * 2, levels === 2 ? [15, 20] : [10, 17], 66 * SPREAD)
  }

  return {
    gap: ranges.gap,
    water: channelPoint(river, 0),
    landmark: { x: butte.shape.x, z: butte.shape.z },
    channel: firstInside([-oasisAlong * .6, 0, oasisAlong, -oasisAlong, 30, -30].map(along => channelPoint(river, along))),
    shore: { x: oasisX, z: oasisZ },
    overlook: { x: table.shape.x, z: table.shape.z },
    places: [
      { role: 'bank', x: landing.x, z: landing.z },
      { role: 'pool', x: plunge.x, z: plunge.z },
      { role: 'rise', x: farTable.shape.x, z: farTable.shape.z },
    ],
    sample(x, z, out, i) {
      const bendX = noise2(x * .011 + o[2], z * .011 + o[3])
      const bendZ = noise2(x * .011 + o[4], z * .011 + o[5])
      const wx = x + bendX * 9
      const wz = z + bendZ * 9
      const r = Math.hypot(x, z)
      const fray = noise2(x * .06 + o[6], z * .06 + o[7]) * 2.6 + noise2(x * .15 + o[8], z * .15 + o[9]) * .8

      // Distance to the river, the two pools, and the slot stream, and to the edge of the canyon floor around
      // them. The slot is less than half as wide as the river canyon.
      const riverAcross = channelDistance(river, x, z)
      const oasis = Math.hypot(x - oasisX, z - oasisZ) + fray * .5
      const slotAcross = slotDistance(x, z)
      const pool = Math.hypot(x - plunge.x, z - plunge.z) + fray * .4
      const water = smoothMin(smoothMin(riverAcross - riverWidth, oasis - oasisRadius, 2),
        Math.min(slotAcross - 1.1, pool - plungeRadius), 2)
      const canyon = smoothMin(smoothMin(riverAcross - canyonWidth(x, z), oasis - oasisRadius - 19, 6),
        Math.min(slotAcross - 6.5, pool - plungeRadius - 10), 5) + fray * .4

      // The potential in strata: one step up to the flats, more for each mesa, and the tablelands outside.
      let potential = 1.25
      for (let m = 0; m < mesas.length; m++) {
        const mesa = mesas[m]
        if (Math.abs(x - mesa.shape.x) > mesa.reach + 8 || Math.abs(z - mesa.shape.z) > mesa.reach + 8) continue
        const climb = -(ellipseDistance(mesa.shape, x, z) + fray * mesa.fray) / mesa.bench + .33
        potential += clamp(climb > 2.05 ? 2.05 + (climb - 2.05) * mesa.sheer : climb, 0, mesa.cap)
      }
      if (r > 78) {
        const gain = ranges.gain(x, z)
        if (gain > 0) {
          const span = r * (1 + .15 * bendX)
          const plate = remapNoise(noise2(wx * .0058 + o[10], wz * .0058 + o[11]))
          const buttes = smoothstep(.26, .6, noise2(wx * .022 + o[12], wz * .022 + o[13]))
          potential += gain * (smoothstep(90, 322, span) * (4.5 + 10 * plate) + smoothstep(108, 168, r) * 3.4 * buttes)
        }
      }
      // The canyon walls climb one stratum for every bench width away from the water.
      const level = terrace(Math.max(0, Math.min(canyon / 6.5 + RISER_START, potential)))

      // Sand ripples on the canyon floor, a rise away from the banks, and dry washes on the flats.
      const floor = .35 + Math.min(1.1, Math.max(0, water) * .06) + noise2(x * .07 + o[14], z * .07 + o[15]) * .22
        + noise2(wx * .02 + o[16], wz * .02 + o[17]) * .3
      const flats = saturate(level) * (1 - smoothstep(1.3, 1.6, level))
      const wash = (1 - smoothstep(.015, .09, Math.abs(noise2(wx * .017 + o[18], wz * .017 + o[19])))) * flats
      const land = floor * (1 - .55 * saturate(level)) - wash * .7
        + STRATUM * level * (1 + .035 * Math.max(0, level - 5))
      const height = shoreline(land, water, 5.5, 2.6)

      const bank = 1 - smoothstep(0, 10, water)
      const drainage = saturate(Math.max(1 - smoothstep(-1, 3.5, water), wash * .7))
      const moisture = saturate(.1 + .12 * remapNoise(noise2(wx * .024 + o[20], wz * .024 + o[21]))
        + bank * .78 + (1 - saturate(level)) * .16)
      const scrub = smoothstep(.05, .5, noise2(wx * .027 + o[22], wz * .027 + o[23]))
      const meadow = saturate((scrub * .75 + bank * .35) * (1 - drainage) * (1 - smoothstep(1.35, 1.6, level)))

      out[i] = height
      out[i + 1] = moisture
      out[i + 2] = drainage
      out[i + 3] = meadow
    },
  }
}

// Glacier Pass: a U-shaped trough between two massifs. An inlet fills the lower trough and runs out through the
// sun gap to the horizon. Up the valley an outwash plain with a tarn and a whaleback of bare rock climbs to a high
// saddle outside the square, and a cirque with its own lake opens in the wall across from the horn.
function glacierPass(sunAzimuth: number, rng: () => number): WorldField {
  const o = offsets(rng, 28)
  const ranges = createRanges(sunAzimuth, rng, 1)

  // The trough runs along the gap azimuth. t is the distance along it toward the gap and w is across it.
  const ux = Math.sin(ranges.gap)
  const uz = -Math.cos(ranges.gap)
  const shift = (rng() - .5) * 26 * SPREAD
  const originX = -uz * shift
  const originZ = ux * shift
  const swing = 6 + rng() * 7
  const swingRate = TAU / (170 + rng() * 70)
  const swingPhase = rng() * TAU
  const widthPhase = rng() * TAU
  const head = (-24 + rng() * 30) * SPREAD
  const saddle = 23 + rng() * 7
  const along = (x: number, z: number) => (x - originX) * ux + (z - originZ) * uz
  const across = (x: number, z: number, t: number) =>
    (z - originZ) * ux - (x - originX) * uz - swing * Math.sin(t * swingRate + swingPhase)

  // The massifs take a fixed share of the square, which leaves the trough floor as the walkable majority.
  const troughHalf = quantile(.64, (x, z) => Math.abs(across(x, z, along(x, z))))
  // The inlet widens slowly toward the edge of the square and opens out to sea beyond it.
  const flare = (t: number) => Math.max(0, t - head) * .05 + Math.max(0, t - 92 * SPREAD) * .62
  const inletDistance = (x: number, z: number) => {
    const t = along(x, z)
    const w = across(x, z, t)
    return (t < head ? Math.hypot(head - t, w) : Math.abs(w)) - flare(t)
  }
  const share = .095 + rng() * .035
  const inletHalf = clamp(quantile(share, inletDistance), 7, troughHalf - 11)

  // A skerry in the inlet, a tarn on the outwash plain, and the meltwater stream between the tarn and the inlet.
  const hasSkerry = rng() < .6
  const skerryT = head + 26 + rng() * 26
  const skerryW = (rng() < .5 ? -1 : 1) * inletHalf * (.2 + rng() * .3)
  const skerryRadius = 3.4 + rng() * 2.2
  const tarnT = head - 38 - rng() * 28
  const tarnSide = rng() < .5 ? -1 : 1
  const tarnW = tarnSide * troughHalf * (.08 + rng() * .3)
  const tarnRadius = 6 + rng() * 3.5
  const streamSway = 2 + rng() * 2.5
  const streamPhase = rng() * TAU
  // The terminal moraine dams the tarn. Its crest bows down the valley and its limbs trail back along the walls.
  const moraineT = tarnT + tarnRadius + 8
  const moraineHeight = 2.4 + rng() * 1.4

  // The world position of a point given along and across the trough.
  const point = (t: number, w: number) => {
    const lateral = w + swing * Math.sin(t * swingRate + swingPhase)
    return { x: originX + ux * t - uz * lateral, z: originZ + uz * t + ux * lateral }
  }
  const room = (spot: { x: number; z: number }) => HALF - Math.max(Math.abs(spot.x), Math.abs(spot.z))

  // The horn is a sharp peak on the foot of one massif, placed where it stands well inside the square.
  const hornSide = rng() < .5 ? -1 : 1
  let horn = { x: 0, z: 0 }
  let best = -Infinity
  for (let tries = 0; tries < 24; tries++) {
    const spot = point(head - 50 + rng() * 90, hornSide * (troughHalf + 13 + rng() * 6))
    const score = Math.min(room(spot), 24) + rng() * 4
    if (score > best) { best = score; horn = spot }
  }
  const hornHeight = 21.5 + rng() * 2
  const hornRadius = 15 + rng() * 4
  const hornTurn = rng() * TAU
  const hornCos = Math.cos(hornTurn)
  const hornSin = Math.sin(hornTurn)

  // The cirque is a round bay that the ice cut into the wall across from the horn. A lake lies against its
  // headwall.
  const cirqueRadius = 21 + rng() * 5
  let cirque = { x: 0, z: 0 }
  let cirqueT = head - 20
  best = -Infinity
  for (let tries = 0; tries < 20; tries++) {
    const t = head - 62 + rng() * 96
    const spot = point(t, -hornSide * (troughHalf + cirqueRadius * .5))
    const score = Math.min(room(spot), 40) - Math.max(0, 34 - Math.abs(t - tarnT)) * .3 + rng() * 4
    if (score > best) { best = score; cirque = spot; cirqueT = t }
  }
  const cirqueLake = point(cirqueT, -hornSide * (troughHalf + cirqueRadius * .82))
  const cirqueLakeRadius = 5.5 + rng() * 2

  // The whaleback is a long hump of bare rock on the outwash plain, on the far side of the valley from the tarn.
  const whaleT = head - 20 - rng() * 14
  const whaleAt = point(whaleT, -tarnSide * troughHalf * (.42 + rng() * .12))
  const whale = ellipse(whaleAt.x, whaleAt.z, 18 + rng() * 5, 9 + rng() * 2.5, Math.atan2(uz, ux))
  const whaleHeight = 6 + rng() * 2

  const inletMiddle = head + 30

  return {
    gap: ranges.gap,
    water: point(inletMiddle, 0),
    landmark: { x: horn.x, z: horn.z },
    channel: firstInside([-12, -4, 8, 20].map(past => ({ ...point(head + past, 0), heading: ranges.gap }))),
    shore: point(inletMiddle, 0),
    overlook: (() => {
      const spot = point(head - 80 * SPREAD, 0)
      return { x: clamp(spot.x, 24 - HALF, HALF - 24), z: clamp(spot.z, 24 - HALF, HALF - 24) }
    })(),
    places: [
      { role: 'pool', ...point(tarnT, tarnW) },
      { role: 'pool', x: cirqueLake.x, z: cirqueLake.z },
      { role: 'rise', x: whale.x, z: whale.z },
    ],
    sample(x, z, out, i) {
      const bendX = noise2(x * .011 + o[0], z * .011 + o[1])
      const bendZ = noise2(x * .011 + o[2], z * .011 + o[3])
      const wx = x + bendX * 9
      const wz = z + bendZ * 9
      const r = Math.hypot(x, z)
      const t = along(x, z)
      const w = across(x, z, t)
      const upValley = head - t

      // Half-width of the trough floor. It swells and narrows along the valley and flares with the inlet. The
      // cirque extends the floor into the wall.
      const floorHalf = Math.max(troughHalf * (1 + .1 * Math.sin(t * .021 + widthPhase)), inletHalf + flare(t) + 9)
      const bay = Math.hypot(x - cirque.x, z - cirque.z) - cirqueRadius
      const lateral = bay < 30 ? smoothMin(Math.abs(w) - floorHalf, bay, 7) : Math.abs(w) - floorHalf

      // The floor: an outwash plain above the head of the inlet, then a climb to the saddle outside the square.
      const moraine = noise2(x * .06 + o[4], z * .06 + o[5])
      const swell = noise2(wx * .021 + o[6], wz * .021 + o[7])
      const inside = saturate(Math.abs(w) / floorHalf)
      // A rock step part of the way up the valley lifts the upper floor into an overlook.
      let land = .45 + Math.max(0, upValley) * .012 + saddle * smoothstep(60, 290, upValley)
        + 3 * smoothstep(74, 96, upValley + swell * 5)
        + 1.5 * inside * inside * inside + moraine * .6 + swell * (.9 + .8 * saturate(upValley / 60))
        + moraineHeight * (1 - smoothstep(0, 1, Math.abs(t - moraineT + w * w * .012 + swell * 7) / 8))
          * (.75 + .5 * moraine) * (1 - .55 * inside * inside)
      // The whaleback: smooth rock with a level spine.
      const hump = ellipseDistance(whale, x, z)
      if (hump < 0) land += whaleHeight * smoothstep(0, .62, -hump / whale.b) * (.9 + .1 * moraine)
      land = smoothMax(land, .3, 1)

      // The massifs: a foot that tops out near the edge of the square, then jagged peaks close outside it.
      const rough = 1 - Math.abs(noise2(wx * .023 + o[8], wz * .023 + o[9]))
      const fine = 1 - Math.abs(noise2(wx * .052 + o[10], wz * .052 + o[11]))
      if (lateral > 0) {
        land += (17 * (1 - Math.exp(-lateral / 17)) + clamp(lateral - 20, 0, 26) * .15) * (.6 + .32 * rough * rough + .08 * fine)
      }
      if (r > 99 && lateral > -4) {
        const gain = ranges.gain(x, z)
        if (gain > 0) {
          // A rounded-square distance, so the peaks start just outside the square on every side.
          const span = Math.sqrt(Math.sqrt(x * x * x * x + z * z * z * z)) * (1 + .1 * bendX)
          const crest = Math.max(0, 1 - Math.abs(noise2(wx * .0085 + o[12], wz * .0085 + o[13])))
          const peaks = (.26 + .74 * crest * crest) * (.62 + .38 * rough) + .2 * fine * crest
          land += gain * smoothstep(111, 285, span) * smoothstep(-4, 34, lateral) * 50 * peaks
        }
      }
      const hx = x - horn.x
      const hz = z - horn.z
      if (Math.abs(hx) < hornRadius * 1.6 && Math.abs(hz) < hornRadius * 1.6) {
        // The summit has four faces and four aretes: the norm sits between a circle and a diamond. The peak is
        // longer along one axis, and a lower shoulder stands on that arete.
        const a = hx * hornCos + hz * hornSin
        const b = hz * hornCos - hx * hornSin
        const reach = Math.pow(Math.pow(Math.abs(a) / 1.5, 1.25) + Math.pow(Math.abs(b), 1.25), .8) / hornRadius
          * (1.12 - .3 * rough * fine)
        const shoulder = Math.hypot((a - hornRadius * .78) * .8, b) / (hornRadius * .55)
        const peak = Math.max(
          reach < 1 ? hornHeight * Math.pow(1 - reach, 1.15) : 0,
          shoulder < 1 ? hornHeight * .56 * Math.pow(1 - shoulder, 1.3) : 0,
        )
        if (peak > land) land = lerp(land, peak, saturate((peak - land) * .5))
      }

      // Signed distance to the waterline: the inlet less the skerry, the tarn and the stream below it, and the
      // cirque lake.
      let water = (t < head ? Math.hypot(upValley, w) : Math.abs(w)) - flare(t) - inletHalf
      if (water < 30) water += noise2(x * .05 + o[14], z * .05 + o[15]) * 2.2 + moraine * .8
      let mound = 0
      if (hasSkerry) {
        const skerry = Math.hypot(t - skerryT, w - skerryW) - skerryRadius + moraine * 1.2
        if (skerry < 5) {
          water = smoothMax(water, -skerry, 1.5)
          mound = 3.4 * smoothstep(-.4, skerryRadius * .85, -skerry)
        }
      }
      if (upValley > -8 && upValley < 110) {
        const tarn = Math.hypot(t - tarnT, w - tarnW) - tarnRadius + moraine * 1.4
        const reach = saturate((t - tarnT) / (head + 6 - tarnT))
        const course = tarnW * (1 - reach) + streamSway * Math.sin(t * .13 + streamPhase) * Math.sin(reach * Math.PI)
        const end = Math.max(tarnT - t, t - head - 6, 0)
        water = smoothMin(water, smoothMin(tarn, Math.hypot(end, w - course) - 1.35, 2), 2)
      }
      if (bay < 12) {
        water = smoothMin(water, Math.hypot(x - cirqueLake.x, z - cirqueLake.z) - cirqueLakeRadius + moraine * 1.2, 2)
      }

      // The skerry rises from its own waterline, and the bed around it is left alone.
      let height = shoreline(land, water, 7, 5)
      if (mound > 0 && water > 0) height = Math.max(height, WATER_LEVEL + mound * saturate(water * .6))

      const floorMask = 1 - smoothstep(-8, 2, lateral)
      const drainage = saturate(1 - smoothstep(-1.5, 4, water))
      const moisture = saturate(.24 + .2 * remapNoise(noise2(wx * .024 + o[16], wz * .024 + o[17]))
        + (1 - smoothstep(0, 20, water)) * .45 - saturate((height - 3) / 18) * .2)
      const snowfield = smoothstep(-.15, .4, noise2(wx * .02 + o[18], wz * .02 + o[19]) + upValley * .005)
      const meadow = saturate(floorMask * snowfield * (1 - drainage) * (1 - smoothstep(0, 16, 14 - water) * .5)
        * smoothstep(-.5, -.1, hump / whale.b))

      out[i] = height
      out[i + 1] = moisture
      out[i + 2] = drainage
      out[i + 3] = meadow
    },
  }
}

/**
 * Build the shape of a world. The seed sets where the water, the high ground, and the open land are, and the
 * kind sets what they are: 0 is Cedar Lake, 1 is Copper Bend, and 2 is Glacier Pass. The same world always gets
 * the same shape.
 */
export function createWorldField(world: World): WorldField {
  const sun = atmosphereFor(world).sun
  const sunAzimuth = Math.atan2(sun[0], -sun[2])
  const rng = mulberry32(Math.imul(world.seed | 0, 0x9e3779b1) ^ Math.imul(world.kind + 1, 0x85ebca6b))
  return world.kind === 1 ? copperBend(sunAzimuth, rng)
    : world.kind === 2 ? glacierPass(sunAzimuth, rng)
    : cedarLake(sunAzimuth, rng)
}
