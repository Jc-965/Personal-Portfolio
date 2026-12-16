// Where a world puts its landmarks, its trailheads, and its cameras. The layout is read off the baked grid, so a
// landmark always stands on ground that a visitor can reach and a camera always clears the terrain, whatever the
// seed drew.
//
// Angles in the result are in degrees, with heading 0 facing -z and positive headings turning toward +x.
import { EXPLORE_EYE_HEIGHT, frameView } from './sketchbookCamera.ts'
import {
  TERRAIN_HALF_SIZE as HALF, TERRAIN_SEGMENTS as N, TERRAIN_WORLD_SIZE, WALK_HALF_SIZE, clamp, forestDensity,
  getTerrainSample, outerHeight, sampleGrid, type OuterTerrain,
} from './terrainField.ts'
import { smoothstep } from './terrainNoise.ts'
import { planFeatures, type Feature } from './worldFeatures.ts'
import type { Place, WorldField } from './worldShape.ts'
import { WATER_LEVEL, type World } from './worlds.ts'

/** What stands at a site. Landmarks.tsx has the model of each kind and TrailMap.tsx has its glyph. */
export type SiteKind = 'trailhead' | 'dock' | 'cairn' | 'camp' | 'bench' | 'stone' | 'hut' | 'boat'

/**
 * A place with a landmark: one dot on the trail map, one model in the world, and one trailhead for the walker.
 */
export interface Site {
  kind: SiteKind
  label: string
  /** Where the landmark stands. y is the undeformed ground there, which is the waterline for a dock or a boat. */
  x: number
  y: number
  z: number
  /** The way a visitor faces on arrival. The landmark is set out along it: a dock runs out along the heading. */
  heading: number
  /** Optional setback and sidestep for places with a clear view past the landmark. */
  approach?: readonly [number, number]
  /** Camera tilt on arrival. */
  tilt: number
}
export interface Perch { label: string; x: number; z: number; heading: number; tilt: number }
export interface Frame { pos: readonly [number, number, number]; look: readonly [number, number, number] }
export interface WorldLayout {
  /** Every landmark of the world. The first four are among trees, on a shore, on high ground, and on open ground. */
  sites: Site[]
  /** Where a visitor arrives at each site, in the same order: a few steps back from the landmark, facing it. */
  perches: Perch[]
  /** Survey compositions. The first is the opening shot and the last is a high overview. */
  views: ({ name: string } & Frame)[]
  /** Frames for the photo recommender. The first looks toward the sun across the water. */
  scenic: Frame[]
  /** Centre of the main water body. */
  water: { x: number; z: number } | null
  /** The signature high point inside the square. */
  landmark: { x: number; y: number; z: number }
  /** The story places of the world, in the square and in the walkable band around it. */
  features?: Feature[]
}

// The landmarks and view names of each kind. The first four sites are found among trees, on the main shore, on
// high ground, and on open ground. The last three stand at the places that the generator shaped, in its order.
// `subjects` picks the two of those places that get a survey view. The trail map and the tests find a site by
// its label.
const PLACES: { sites: [SiteKind, string][]; views: string[]; subjects: [number, number] }[] = [
  { sites: [['trailhead', 'fern trail'], ['dock', 'water edge'], ['cairn', 'stone rise'], ['camp', 'sun pocket'],
      ['bench', 'heron pond'], ['stone', 'bald knoll'], ['hut', 'old cabin']],
    views: ['tree line', 'ridge table', 'creek bend', 'heron pond', 'bald knoll', 'overview'], subjects: [0, 1] },
  { sites: [['trailhead', 'river grove'], ['camp', 'oasis bank'], ['cairn', 'mesa rim'], ['stone', 'red flats'],
      ['boat', 'river landing'], ['bench', 'slot pool'], ['hut', 'far table']],
    views: ['river bend', 'butte wall', 'canyon floor', 'slot canyon', 'far table', 'overview'], subjects: [1, 2] },
  { sites: [['trailhead', 'moraine path'], ['dock', 'inlet shore'], ['cairn', 'pass overlook'], ['camp', 'ice shelf'],
      ['hut', 'tarn hut'], ['bench', 'cirque lake'], ['stone', 'whaleback']],
    views: ['inlet mouth', 'horn face', 'meltwater run', 'cirque lake', 'whaleback', 'overview'], subjects: [1, 2] },
]

/** How far back from its landmark a visitor arrives, per kind. */
const STANDOFF: Record<SiteKind, number> = {
  trailhead: 5.5, dock: 7.5, cairn: 5, camp: 7, bench: 5.5, stone: 6.5, hut: 9, boat: 6,
}
/**
 * The visitor also stands this share of the standoff to the left, which sets the landmark just right of centre. The
 * offset is under five degrees, so a hut or a bench still fits the narrow view of a phone held upright.
 */
const SIDESTEP = .08
/**
 * Where the second piece of a landmark stands, as steps forward and to the right of its site: the tent of a camp,
 * whose fire is the site, the easel beside a trailhead's signpost, and the boat at the end of a dock.
 */
export const COMPANION: Partial<Record<SiteKind, readonly [number, number]>> = {
  camp: [1.2, 3.2], trailhead: [-.9, -2.5], dock: [5.5, 1.4],
}
// Ground that must be dry and close to level for a landmark to stand, as steps forward and to the right of the
// site. A camp needs room for its tent and its seat, a hut for its four corners, and a stone for the two beside it.
const LEVEL: [number, number][] = [[1.3, 0], [-1.3, 0], [0, 1.3], [0, -1.3]]
const FOOTPRINT: Partial<Record<SiteKind, [number, number][]>> = {
  camp: [...LEVEL, [1.2, 3.2]],
  trailhead: [...LEVEL, [-.9, -2.5]],
  hut: [[1.7, 1.7], [1.7, -1.7], [-1.7, 1.7], [-1.7, -1.7]],
  stone: [...LEVEL, [.3, 2], [.6, -1.8]],
}
/** Half the vertical field of view that a landmark is kept inside on arrival, in degrees below the line of sight. */
const FRAME_BELOW = 17

const SIZE = N + 1
const STEP = TERRAIN_WORLD_SIZE / N
const DEGREES = 180 / Math.PI
/** A landmark and its perch keep this far from the edge of the square, and the cameras keep CAMERA_MARGIN. */
const SITE_MARGIN = 14
const CAMERA_MARGIN = 7.5
/** Landmarks stand at least this far apart, which also keeps their glyphs apart on the trail map. */
const SITE_SPACING = 30
/** The ground between a perch and its landmark is checked in steps of this length. */
const ROUTE_STEP = 1.3
const round = (value: number) => Math.round(value * 100) / 100

/** Where a visitor arrives at a site: back along the heading and a little to the left. */
export function perchOf(site: Site): Perch {
  const heading = site.heading / DEGREES
  const back = site.approach?.[0] ?? STANDOFF[site.kind]
  const left = site.approach?.[1] ?? back * SIDESTEP
  return {
    label: site.label,
    x: round(site.x - Math.sin(heading) * back - Math.cos(heading) * left),
    z: round(site.z + Math.cos(heading) * back - Math.sin(heading) * left),
    heading: site.heading,
    tilt: site.tilt,
  }
}

/** A point `along` units forward and `across` units to the right of a site, as its heading sets them. */
export function beside(site: Site, along: number, across: number) {
  const heading = site.heading / DEGREES
  return {
    x: site.x + Math.sin(heading) * along + Math.cos(heading) * across,
    z: site.z - Math.cos(heading) * along + Math.sin(heading) * across,
  }
}

/** A solid piece of a landmark: where it stands, and the radius that a walker and the trees keep out of. */
export interface Footing { x: number; z: number; radius: number }
const SOLID: Record<SiteKind, [number, number]> = {
  trailhead: [.35, .7], dock: [0, 0], cairn: [.8, 0], camp: [.75, 1.5], bench: [1, 0], stone: [.75, 0], hut: [2.35, 0], boat: [1.1, 0],
}

/** The solid pieces of a landmark. A dock has none, because it stands over the water. */
export function footings(site: Site): Footing[] {
  const [radius, second] = SOLID[site.kind]
  const companion = COMPANION[site.kind]
  return [
    ...(radius ? [{ x: site.x, z: site.z, radius }] : []),
    ...(second && companion ? [{ ...beside(site, companion[0], companion[1]), radius: second }] : []),
  ]
}

/**
 * Plan the landmarks, the survey views, and the photo frames of a world from its baked grid. With the outer
 * terrain, the story places can also stand in the walkable band around the square.
 */
export function planLayout(
  world: World, field: WorldField, grid: Float32Array, sun: readonly [number, number, number], outer?: OuterTerrain,
): WorldLayout {
  const places = PLACES[world.kind] ?? PLACES[0]
  const height = (x: number, z: number) => sampleGrid(grid, x, z)
  const surface = (x: number, z: number) => Math.max(height(x, z), WATER_LEVEL)
  const sunAzimuth = Math.atan2(sun[0], -sun[2])
  const vertex = (x: number, z: number) =>
    clamp(Math.round((z + HALF) / STEP), 0, N) * SIZE + clamp(Math.round((x + HALF) / STEP), 0, N)

  // Label every connected region of water and of land. Water regions get positive labels and land regions get
  // negative ones, and `sizes` holds the vertex count of each under the absolute label.
  const body = new Int32Array(SIZE * SIZE)
  const sizes = [0]
  const wet: boolean[] = [false]
  const stack: number[] = []
  for (let start = 0; start < body.length; start++) {
    if (body[start]) continue
    const under = grid[start * 4] < WATER_LEVEL
    const label = under ? sizes.length : -sizes.length
    sizes.push(0)
    wet.push(under)
    body[start] = label
    stack.push(start)
    const join = (next: number) => {
      if (body[next] || (grid[next * 4] < WATER_LEVEL) !== under) return
      body[next] = label
      stack.push(next)
    }
    while (stack.length) {
      const i = stack.pop()!
      sizes[Math.abs(label)]++
      const col = i % SIZE
      if (col > 0) join(i - 1)
      if (col < N) join(i + 1)
      if (i >= SIZE) join(i - SIZE)
      if (i + SIZE < body.length) join(i + SIZE)
    }
  }
  // The largest water region is the main body.
  let main = 0
  for (let label = 1; label < sizes.length; label++) if (wet[label] && sizes[label] > (sizes[main] || 0)) main = label
  // An island is a land region too small to hold a trailhead. A river can split the mainland in two, so every
  // large region counts as mainland.
  const mainland = (i: number) => body[i] < 0 && sizes[-body[i]] > SIZE * SIZE * .03

  // Distance from every vertex to the nearest vertex of a set, by a two-pass chamfer sweep.
  const distanceTo = (inSet: (i: number) => boolean) => {
    const distance = new Float32Array(SIZE * SIZE)
    for (let i = 0; i < distance.length; i++) distance[i] = inSet(i) ? 0 : 1e6
    const diagonal = STEP * Math.SQRT2
    // Sweep down the rows taking the shortest way in from the left and from above, then back up the rows taking
    // it from the right and from below.
    for (let row = 0, i = 0; row < SIZE; row++) {
      for (let col = 0; col < SIZE; col++, i++) {
        let d = distance[i]
        if (col > 0 && distance[i - 1] + STEP < d) d = distance[i - 1] + STEP
        if (row > 0) {
          if (distance[i - SIZE] + STEP < d) d = distance[i - SIZE] + STEP
          if (col > 0 && distance[i - SIZE - 1] + diagonal < d) d = distance[i - SIZE - 1] + diagonal
          if (col < N && distance[i - SIZE + 1] + diagonal < d) d = distance[i - SIZE + 1] + diagonal
        }
        distance[i] = d
      }
    }
    for (let row = N, i = SIZE * SIZE - 1; row >= 0; row--) {
      for (let col = N; col >= 0; col--, i--) {
        let d = distance[i]
        if (col < N && distance[i + 1] + STEP < d) d = distance[i + 1] + STEP
        if (row < N) {
          if (distance[i + SIZE] + STEP < d) d = distance[i + SIZE] + STEP
          if (col < N && distance[i + SIZE + 1] + diagonal < d) d = distance[i + SIZE + 1] + diagonal
          if (col > 0 && distance[i + SIZE - 1] + diagonal < d) d = distance[i + SIZE - 1] + diagonal
        }
        distance[i] = d
      }
    }
    return distance
  }
  const toWater = distanceTo(i => body[i] > 0)

  // The centre of the main water body: open water near its centroid. The centroid itself can fall on an island
  // or outside a bend, so the vertex that is well clear of the banks and closest to it is used.
  let water: WorldLayout['water'] = null
  if (main > 0) {
    let sumX = 0, sumZ = 0
    for (let i = 0; i < body.length; i++) {
      if (body[i] !== main) continue
      sumX += i % SIZE
      sumZ += Math.floor(i / SIZE)
    }
    const col = sumX / sizes[main]
    const row = sumZ / sizes[main]
    const toBank = distanceTo(i => body[i] !== main)
    let best = -Infinity
    let at = 0
    for (let i = 0; i < body.length; i++) {
      if (body[i] !== main) continue
      const score = Math.min(toBank[i], 9) - .35 * STEP * Math.hypot(i % SIZE - col, Math.floor(i / SIZE) - row)
      if (score > best) { best = score; at = i }
    }
    water = { x: round(at % SIZE * STEP - HALF), z: round(Math.floor(at / SIZE) * STEP - HALF) }
  }
  const focus = water ?? field.water

  // Distance to the water around a point that the generator names: the pool it lies in, or the reach of the
  // main body beside it. The shore site faces the pool that the generator points at, which is the oasis at
  // Copper Bend and the main body elsewhere.
  const waterNear = (place: { x: number; z: number }, reach: number) => distanceTo(i =>
    body[i] > 0 && Math.hypot(i % SIZE * STEP - HALF - place.x, Math.floor(i / SIZE) * STEP - HALF - place.z) < reach)
  const hinted = body[vertex(field.shore.x, field.shore.z)]
  const pool = hinted > 0 ? hinted : main
  const toShore = main > 0 ? distanceTo(i => body[i] === pool) : toWater

  // The landmark is the highest vertex near the spot where the generator raised it.
  let landmark = { x: field.landmark.x, y: height(field.landmark.x, field.landmark.z), z: field.landmark.z }
  for (let dz = -14; dz <= 14; dz += STEP) {
    for (let dx = -14; dx <= 14; dx += STEP) {
      const x = clamp(field.landmark.x + dx, -HALF + 6, HALF - 6)
      const z = clamp(field.landmark.z + dz, -HALF + 6, HALF - 6)
      const y = height(x, z)
      if (y > landmark.y) landmark = { x, y, z }
    }
  }
  landmark = { x: round(landmark.x), y: round(landmark.y), z: round(landmark.z) }

  const inside = (x: number, z: number, margin: number) => Math.abs(x) <= HALF - margin && Math.abs(z) <= HALF - margin
  // Walk the ground in front of a point for `length` units. Returns the steepest sight line needed to see over
  // it, as rise over run from eye level, or undefined when the route leaves the walkable area, steps too high,
  // or meets water.
  const route = (x: number, z: number, heading: number, length: number) => {
    const dx = Math.sin(heading)
    const dz = -Math.cos(heading)
    let previous = height(x, z)
    const eye = previous + EXPLORE_EYE_HEIGHT
    let sight = -Infinity
    for (let k = 1; k * ROUTE_STEP <= length + ROUTE_STEP / 2; k++) {
      const px = x + dx * k * ROUTE_STEP
      const pz = z + dz * k * ROUTE_STEP
      if (!inside(px, pz, CAMERA_MARGIN)) return undefined
      const h = height(px, pz)
      if (h < WATER_LEVEL + .2 || Math.abs(h - previous) > 1.5) return undefined
      sight = Math.max(sight, (h - eye) / (k * ROUTE_STEP))
      previous = h
    }
    return sight
  }
  // How far the ground falls away in front of a point: the mean drop below eye level from 10 to 46 units out,
  // straight ahead and half a radian to either side.
  const openness = (x: number, z: number, heading: number) => {
    const eye = height(x, z) + EXPLORE_EYE_HEIGHT
    let drop = 0
    for (const turn of [-.5, 0, .5]) {
      for (let d = 10; d <= 46; d += 6) {
        drop += eye - surface(x + Math.sin(heading + turn) * d, z - Math.cos(heading + turn) * d)
      }
    }
    return drop / 21
  }
  const bearing = (x: number, z: number, to: { x: number; z: number }) => Math.atan2(to.x - x, -(to.z - z))
  // How much ground stands above head height within 16 units of a point, averaged over eight directions.
  const enclosure = (x: number, z: number) => {
    const head = height(x, z) + EXPLORE_EYE_HEIGHT
    let walls = 0
    for (let k = 0; k < 8; k++) {
      for (const d of [8, 16]) {
        walls += Math.max(0, surface(x + Math.sin(k * Math.PI / 4) * d, z - Math.cos(k * Math.PI / 4) * d) - head)
      }
    }
    return walls / 16
  }

  // Candidate spots for a visitor to stand: every second vertex that is dry, gentle, and clear of the edge.
  interface Spot {
    x: number; z: number; i: number; h: number; slope: number; meadow: number; moisture: number; forest: number
  }
  const spots: Spot[] = []
  const first = Math.ceil(SITE_MARGIN / STEP)
  for (let row = first; row <= N - first; row += 2) {
    for (let col = first; col <= N - first; col += 2) {
      const i = row * SIZE + col
      const h = grid[i * 4]
      if (h < WATER_LEVEL + .25 || toWater[i] < 1.5 || !mainland(i)) continue
      const slope = Math.hypot(grid[(i + 1) * 4] - grid[(i - 1) * 4], grid[(i + SIZE) * 4] - grid[(i - SIZE) * 4]) / (2 * STEP)
      if (slope > .33) continue
      const x = col * STEP - HALF
      const z = row * STEP - HALF
      const sample = getTerrainSample(x, z, grid)
      spots.push({ x, z, i, h, slope, meadow: sample.meadow, moisture: sample.moisture, forest: forestDensity(sample, x, z) })
    }
  }
  const ranked = spots.map(spot => spot.h).sort((a, b) => a - b)
  const highLine = ranked.length ? ranked[Math.floor(ranked.length * .86)] : 0

  // Where the landmark of a kind would stand for a visitor at (x, z) who faces `heading`, or undefined when the
  // ground does not suit it. A dock and a boat stand where the line of sight meets the water. Everything else
  // stands on dry, nearly level ground at the end of a clear walk.
  const stand = (kind: SiteKind, x: number, z: number, heading: number) => {
    const fx = Math.sin(heading), fz = -Math.cos(heading)
    const rx = Math.cos(heading), rz = Math.sin(heading)
    const back = STANDOFF[kind]
    const left = back * SIDESTEP
    if (kind === 'dock' || kind === 'boat') {
      // Follow the heading to the waterline, then check the walk from the perch that this waterline gives.
      let reach = 0
      let previous = height(x, z)
      for (; reach <= 22; reach += .5) {
        const h = height(x + fx * reach, z + fz * reach)
        if (h < WATER_LEVEL + .04) break
        if (Math.abs(h - previous) > .7) return undefined
        previous = h
      }
      if (reach > 22 || reach < 1) return undefined
      const sx = x + fx * reach, sz = z + fz * reach
      // A dock needs open water under its whole length.
      if (kind === 'dock' && [3, 6, 9].some(out => height(sx + fx * out, sz + fz * out) > WATER_LEVEL - .25)) return undefined
      const px = sx - fx * back - rx * left, pz = sz - fz * back - rz * left
      if (!inside(px, pz, SITE_MARGIN) || !inside(sx, sz, SITE_MARGIN) || height(px, pz) < WATER_LEVEL + .3) return undefined
      const sight = route(px, pz, heading, back - 1.6)
      return sight === undefined ? undefined : { x: sx, z: sz, px, pz, sight }
    }
    const sight = route(x, z, heading, back + 1.5)
    if (sight === undefined || sight > .1) return undefined
    const sx = x + fx * back + rx * left, sz = z + fz * back + rz * left
    const base = height(sx, sz)
    if (!inside(sx, sz, SITE_MARGIN) || base < WATER_LEVEL + .35 || Math.abs(base - height(x, z)) > 2.4) return undefined
    for (const [along, across] of FOOTPRINT[kind] ?? LEVEL) {
      const h = height(sx + fx * along + rx * across, sz + fz * along + rz * across)
      if (h < WATER_LEVEL + .35 || Math.abs(h - base) > (Math.hypot(along, across) > 1.5 ? .75 : .45)) return undefined
    }
    return { x: sx, z: sz, px: x, pz: z, sight }
  }

  // Pick the best-scoring spot whose landmark can stand and keeps its distance from the sites already chosen.
  // `headings` lists the azimuths to try for a spot, best first.
  const sites: Site[] = []
  const pick = (
    [kind, label]: [SiteKind, string], tilt: number,
    score: (spot: Spot) => number,
    headings: (spot: Spot) => number[],
  ) => {
    const order = spots.map(spot => ({ spot, score: score(spot) }))
      .filter(entry => entry.score > -Infinity)
      .sort((a, b) => b.score - a.score)
    for (const { spot } of order) {
      if (sites.some(site => Math.hypot(site.x - spot.x, site.z - spot.z) < SITE_SPACING - STANDOFF[kind])) continue
      for (const heading of headings(spot)) {
        const found = stand(kind, spot.x, spot.z, heading)
        if (!found || sites.some(site => Math.hypot(site.x - found.x, site.z - found.z) < SITE_SPACING)) continue
        // Look along the preferred tilt, raised when the ground ahead climbs and lowered when the landmark
        // stands below the visitor, so that it is inside the frame on arrival.
        const clear = Math.atan(found.sight) * DEGREES + 4
        const y = Math.max(height(found.x, found.z), WATER_LEVEL)
        const aim = Math.atan2(y + 1 - height(found.px, found.pz) - EXPLORE_EYE_HEIGHT, STANDOFF[kind]) * DEGREES
        const site: Site = {
          kind, label, x: round(found.x), y: round(y), z: round(found.z),
          heading: round(wrapDegrees(heading * DEGREES)),
          tilt: round(clamp(Math.min(Math.max(tilt, clear), aim + FRAME_BELOW), -24, 9)),
        }
        sites.push(site)
        return site
      }
    }
    return undefined
  }
  const fan = (centre: number, spread: number, count: number) =>
    Array.from({ length: count }, (_, k) => centre + Math.ceil(k / 2) * (k % 2 ? 1 : -1) * spread)
  const anyHeading = (spot: Spot) => fan(bearing(spot.x, spot.z, focus), Math.PI / 8, 16)
  const clearOf = (spot: Spot, from: { x: number; z: number }[], reach: number) =>
    from.every(other => Math.hypot(other.x - spot.x, other.z - spot.z) >= reach)
  // A site that found no place by its own rule takes the gentlest ground far from the others.
  const anywhere = (entry: [SiteKind, string], tilt: number) => {
    const kind: SiteKind = entry[0] === 'dock' || entry[0] === 'boat' ? 'bench' : entry[0]
    return pick([kind, entry[1]], tilt, spot => -spot.slope * 3
      + Math.min(60, ...sites.map(site => Math.hypot(site.x - spot.x, site.z - spot.z))) * .05, anyHeading)
  }

  // The gradient of a distance map points away from the water, so the opposite way faces it.
  const toward = (distance: Float32Array) => (spot: Spot) => {
    const gx = distance[spot.i + 1] - distance[spot.i - 1]
    const gz = distance[spot.i + SIZE] - distance[spot.i - SIZE]
    return Math.atan2(-gx, gz)
  }
  // A spot on a shore: a set distance back from the water of `distance`, on low ground with an open view.
  const onShore = (entry: [SiteKind, string], distance: Float32Array, near: number, far: number) => {
    const face = toward(distance)
    const ideal = (near + far) / 2
    return pick(entry, -3,
      spot => (distance[spot.i] < near || distance[spot.i] > far || spot.h > 4.5 ? -Infinity
        : -Math.abs(distance[spot.i] - ideal) * .3 - spot.h * .4 + Math.min(openness(spot.x, spot.z, face(spot)), 4)),
      spot => fan(face(spot), .14, 7))
  }
  // How far from the water a visitor stands for each kind of shore landmark, nearest and farthest.
  const SHORE: Partial<Record<SiteKind, [number, number]>> = { dock: [6, 15], boat: [5, 13], camp: [13, 20], hut: [12, 19] }
  const ashore = (entry: [SiteKind, string], distance: Float32Array) => {
    const [near, far] = SHORE[entry[0]] ?? [8, 15]
    return onShore(entry, distance, near, far)
  }
  // The places that the generator shaped keep clear of the first four sites.
  const reserved = field.places.filter(place => place.role !== 'bank')
  const free = (spot: Spot) => clearOf(spot, reserved, 26)

  // Shore: far enough back for the walk to stay dry, facing the nearest water.
  const shore = ashore(places.sites[1], toShore)
    ?? pick(places.sites[1][0] === 'dock' ? ['bench', places.sites[1][1]] : places.sites[1], -3, spot => -toShore[spot.i], anyHeading)

  // High ground: among the highest walkable spots, facing where the ground falls away toward the valley.
  const outlook = (spot: Spot) => {
    const home = bearing(spot.x, spot.z, focus)
    return fan(home, Math.PI / 10, 9).sort((a, b) =>
      openness(spot.x, spot.z, b) + Math.cos(b - home) - openness(spot.x, spot.z, a) - Math.cos(a - home))
  }
  const high = pick(places.sites[2], -8,
    spot => (spot.h < 3 || !free(spot) ? -Infinity : Math.min(spot.h, 14) + (spot.h < highLine ? -3 : 0)
      + 14 * (1 - smoothstep(4, 30, Math.hypot(spot.x - field.overlook.x, spot.z - field.overlook.z)))),
    outlook)
    ?? pick(places.sites[2], -8, spot => spot.h, anyHeading)

  // Open ground: the best meadow that stands back far enough to take in the landmark, facing it.
  const flats = pick(places.sites[3], -4,
    spot => (!free(spot) ? -Infinity
      : spot.meadow - spot.moisture * .5 - spot.slope * 2 + Math.min(toWater[spot.i], 20) * .012
        + (spot.meadow > .3 ? 0 : -1) - Math.max(0, spot.h - 7) * .2
        - Math.max(0, 28 - Math.hypot(spot.x - landmark.x, spot.z - landmark.z)) * .06 - enclosure(spot.x, spot.z) * .5),
    spot => fan(bearing(spot.x, spot.z, landmark), Math.PI / 8, 16))
    ?? pick(places.sites[3], -4, spot => -spot.h, anyHeading)

  // Trees: the densest stand that is left, facing the water.
  const trees = pick(places.sites[0], -6,
    spot => (spot.h > 10.5 || !free(spot) ? -Infinity : spot.forest - Math.max(0, 6 - toWater[spot.i]) * .05),
    anyHeading)
    ?? pick(places.sites[0], -6, () => 0, anyHeading)

  // The remaining sites stand at the places that the generator shaped: on the shore of a pool or a reach of the
  // main water, on top of a rise, or in the middle of open ground.
  const shaped = (entry: [SiteKind, string], place: Place | undefined) => {
    if (!place) return undefined
    const off = (spot: Spot) => Math.hypot(spot.x - place.x, spot.z - place.z)
    if (place.role === 'rise') {
      return pick(entry, -8, spot => (off(spot) > 13 ? -Infinity : spot.h - off(spot) * .25), outlook)
    }
    if (place.role === 'ground') {
      return pick(entry, -4, spot => (off(spot) > 17 ? -Infinity : -Math.abs(off(spot) - STANDOFF[entry[0]]) * .3 - spot.slope * 3),
        spot => fan(bearing(spot.x, spot.z, place), Math.PI / 8, 16))
    }
    // Steep banks can leave no room at the usual distance, so a second pass takes any dry spot near that water.
    const distance = waterNear(place, place.role === 'pool' ? 22 : 30)
    return ashore(entry, distance) ?? onShore(entry, distance, 4, 26)
  }
  const extras = places.sites.slice(4).map((entry, k) => shaped(entry, field.places[k]) ?? anywhere(entry, -5))

  // A world always has all of its sites. One that found no ground at all falls back to the middle of the map.
  const found = [trees, shore, high, flats, ...extras]
  const ordered = found.map((site, k): Site => site ?? {
    kind: places.sites[k][0], label: places.sites[k][1], x: 0, y: round(surface(0, -STANDOFF[places.sites[k][0]])),
    z: -STANDOFF[places.sites[k][0]], heading: 0, tilt: -4,
  })
  const perches = ordered.map(perchOf)

  // Lift a camera and its target together until the sight line clears the ground by `margin`.
  const inBounds = (x: number, z: number) => Math.abs(x) <= HALF - CAMERA_MARGIN && Math.abs(z) <= HALF - CAMERA_MARGIN
  const liftFor = (frame: Frame, margin: number) => {
    let lift = 0
    for (let k = 0; k <= 10; k++) {
      const t = k / 10
      const ground = surface(frame.pos[0] + (frame.look[0] - frame.pos[0]) * t, frame.pos[2] + (frame.look[2] - frame.pos[2]) * t)
      lift = Math.max(lift, ground + margin - (frame.pos[1] + (frame.look[1] - frame.pos[1]) * t))
    }
    return lift
  }
  // How much of the main water a camera sees along its heading and a little to either side.
  const waterAhead = (x: number, z: number, heading: number) => {
    let seen = 0
    for (const turn of [-.22, 0, .22]) {
      for (let d = 14; d <= 74; d += 6) {
        const px = x + Math.sin(heading + turn) * d
        const pz = z - Math.cos(heading + turn) * d
        if (Math.abs(px) > HALF || Math.abs(pz) > HALF) break
        if (height(px, pz) < WATER_LEVEL) seen += turn ? .6 : 1
      }
    }
    return seen
  }
  interface Shot { x: number; z: number; heading: number; score: number }
  const apart = (shot: Shot, others: { pos: readonly number[] }[], spacing: number) =>
    others.every(other => Math.hypot(other.pos[0] - shot.x, other.pos[2] - shot.z) >= spacing)
  // Build a frame at `above` units over the ground, lifted to clear its sight line.
  const frame = (shot: Shot, above: number, tilt: number, distance: number): Frame => {
    const base = frameView(round(shot.x), round(surface(shot.x, shot.z) + above), round(shot.z),
      round(shot.heading * DEGREES), tilt, distance)
    const lift = Math.max(0, liftFor(base, 2.2))
    return frameView(base.pos[0], round(base.pos[1] + lift), base.pos[2], round(shot.heading * DEGREES), tilt, distance)
  }
  const best = (shots: Shot[], others: { pos: readonly number[] }[], spacing: number) => {
    shots.sort((a, b) => b.score - a.score)
    for (const gap of [spacing, spacing * .6, 0]) {
      const shot = shots.find(candidate => apart(candidate, others, gap))
      if (shot) return shot
    }
    return { x: 0, z: 30, heading: sunAzimuth, score: 0 }
  }

  // Shots toward the sun across the water: stand back from a point on the main body, down-sun of it.
  const sunward: Shot[] = []
  const targets = [focus]
  for (let i = 0; i < body.length; i += 59) {
    if (body[i] === main && main > 0) targets.push({ x: i % SIZE * STEP - HALF, z: Math.floor(i / SIZE) * STEP - HALF })
  }
  for (const target of targets) {
    for (const turn of [0, -.1, .1, -.2, .2, -.3, .3, -.4, .4]) {
      for (const back of [30, 38, 46, 54]) {
        const heading = sunAzimuth + turn
        const x = target.x - Math.sin(heading) * back
        const z = target.z + Math.cos(heading) * back
        if (!inBounds(x, z)) continue
        // The opening camera must also clear the ground it flies in over.
        const y = surface(x, z) + 18
        let blocked = 0
        for (let d = 4; d <= 30; d += 2) {
          blocked = Math.max(blocked, surface(x + Math.sin(heading) * d, z - Math.cos(heading) * d) + 2 + d * .32 - y)
        }
        sunward.push({ x, z, heading, score: waterAhead(x, z, heading) - Math.abs(turn) * 6 - Math.max(0, blocked) * 2
          + (height(x, z) > WATER_LEVEL ? 1.5 : 0) })
      }
    }
  }

  // Shots of a subject from all around it, preferring its lit side and a camera that stands below it.
  const circling = (subject: { x: number; z: number }, top: number) => {
    const shots: Shot[] = []
    for (let k = 0; k < 16; k++) {
      const from = k * Math.PI / 8
      for (const back of [28, 34, 40]) {
        const x = subject.x + Math.sin(from) * back
        const z = subject.z - Math.cos(from) * back
        if (!inBounds(x, z)) continue
        const heading = bearing(x, z, subject)
        shots.push({ x, z, heading, score: -Math.cos(heading - sunAzimuth) * 2 - Math.abs(back - 34) * .05
          + (height(x, z) > WATER_LEVEL ? 1 : 0) - Math.max(0, height(x, z) - top * .5) })
      }
    }
    return shots
  }
  const around = circling(landmark, landmark.y)
  // The two shaped places that get a view of their own. The landmark stands in when the generator named none.
  const subjects = places.subjects.map(k => {
    const site = ordered[4 + k]
    return circling(field.places[k] ?? site ?? landmark, site ? site.y : landmark.y)
  })

  // Shots along the main channel in both directions, from a few points along it.
  const reach: Shot[] = []
  for (const flip of [0, Math.PI]) {
    for (const back of [8, 16, 24]) {
      for (const turn of [0, -.25, .25]) {
        const heading = field.channel.heading + flip + turn
        const x = field.channel.x - Math.sin(heading) * back
        const z = field.channel.z + Math.cos(heading) * back
        if (!inBounds(x, z)) continue
        reach.push({ x, z, heading, score: waterAhead(x, z, heading) - Math.abs(turn) * 4 })
      }
    }
  }

  const views: WorldLayout['views'] = []
  views.push({ name: places.views[0], ...frame(best(sunward, [], 0), 18, -15, 40) })
  views.push({ name: places.views[1], ...frame(best(around, views, 24), 9, -9, 30) })
  views.push({ name: places.views[2], ...frame(best(reach.length ? reach : sunward.concat(around), views, 18), 11, -17, 26) })
  views.push({ name: places.views[3], ...frame(best(subjects[0], views, 22), 9, -12, 30) })
  views.push({ name: places.views[4], ...frame(best(subjects[1], views, 22), 9, -10, 30) })
  views.push({ name: places.views[5], ...frameView(
    round(clamp(focus.x * .5, -46, 46)), 66, round(clamp(focus.z * .5, -46, 40) + 44), 0, -54, 78) })

  // The photo frames stand apart from the survey cameras and from each other, so the recommender always has a
  // print that differs from the visitor's own view.
  const scenic: Frame[] = []
  scenic.push(frame(best(sunward, views, 16), 11, -12, 29))
  scenic.push(frame(best(around, [...views, ...scenic], 20), 8, -10, 27))
  scenic.push(frame(best(reach.concat(sunward, around), [...views, ...scenic], 20), 10, -13, 27))
  for (const shots of subjects) scenic.push(frame(best(shots, [...views, ...scenic], 20), 8, -11, 27))

  // The story places stand clear of the landmarks, in the square and in the band around it.
  const features = planFeatures({
    kind: world.kind, seed: world.seed, water: WATER_LEVEL, half: HALF, reach: outer ? WALK_HALF_SIZE : HALF,
    sample: (x, z) => getTerrainSample(x, z, grid, outer),
    height: (x, z) => (outer && outerHeight(outer, x, z)) ?? height(x, z),
    sites: ordered.map((site, k) => ({
      kind: site.kind, x: site.x, z: site.z, px: perches[k].x, pz: perches[k].z, heading: site.heading / DEGREES,
    })),
    pools: field.places.filter(place => place.role === 'pool'),
    crossings: field.crossings ?? [],
    focus,
  })

  return { sites: ordered, perches, views, scenic, water, landmark, features }
}

function wrapDegrees(angle: number) {
  return angle - 360 * Math.round(angle / 360)
}
