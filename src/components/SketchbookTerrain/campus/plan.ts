// The campus in world units: the dataset decoded once into the positions, heights, and masks that the bake, the
// models, the map, and the walker all read.
//
// The sculptable square covers the frame that the dataset names, with north along -z and east along +x. One scale
// maps metres to world units. Keep the relief of the ravines close to plan scale, with a little extra height for
// storeys so that windows remain legible in the survey views.
import { TERRAIN_WORLD_SIZE, WALK_HALF_SIZE } from '../terrainField.ts'
import { clamp, lerp, noise2, smoothstep } from '../terrainNoise.ts'
import type { CampusBuilding, CampusData, ContextBuilding, ElevationGrid, Line } from './campusTypes.ts'

/** A ring or a polyline on the ground as x, z pairs in world units. */
export type Outline = number[]

export interface Block {
  /** The CMUMaps record of a campus building, or the OpenStreetMap record of a building around the campus. */
  campus?: CampusBuilding
  context?: ContextBuilding
  /** The outer wall, then the courtyards inside it. Every ring turns from +x toward +z. */
  rings: Outline[]
  floors: number
  /** The lowest ground at the walls, and the height of the eaves. */
  base: number
  top: number
  /** The middle of the outer wall's bounding box, and half its diagonal. */
  x: number
  z: number
  radius: number
}

export interface Ribbon {
  line: Outline
  /** Full width in world units. */
  width: number
  /** 3 is an avenue, 2 a main street, 1 a side street, 0 a service drive, and -1 a footpath. */
  rank: number
  name?: string
  steps?: boolean
  bridge?: boolean
}

export interface Lawn {
  rings: Outline[]
  /** 0 is mown grass, 1 woodland, 2 a garden, and 3 parkland. */
  kind: number
  name?: string
}

/** A square raster over the walkable land and a margin around it, one byte or word per cell. */
export interface Raster<T extends Uint8Array | Uint16Array> {
  cells: T
  size: number
  /** Half the side of the covered square, and the side of one cell, in world units. */
  reach: number
  cell: number
}

function createRaster<T extends Uint8Array | Uint16Array>(cells: T, size: number, reach: number): Raster<T> {
  return { cells, size, reach, cell: reach * 2 / size }
}

/** The value of the cell that holds a point, or 0 outside the raster. */
export function cellAt(raster: Raster<Uint8Array | Uint16Array>, x: number, z: number) {
  const col = Math.floor((x + raster.reach) / raster.cell)
  const row = Math.floor((z + raster.reach) / raster.cell)
  return col < 0 || row < 0 || col >= raster.size || row >= raster.size ? 0 : raster.cells[row * raster.size + col]
}

// Fill the cells whose centres lie inside a shape with holes, by the even-odd rule on each row.
function fillRings(raster: Raster<Uint8Array | Uint16Array>, rings: Outline[], value: number) {
  let low = Infinity, high = -Infinity
  for (const ring of rings) {
    for (let i = 1; i < ring.length; i += 2) {
      if (ring[i] < low) low = ring[i]
      if (ring[i] > high) high = ring[i]
    }
  }
  const { size, reach, cell, cells } = raster
  const first = Math.max(0, Math.floor((low + reach) / cell))
  const last = Math.min(size - 1, Math.floor((high + reach) / cell))
  const crossings: number[] = []
  for (let row = first; row <= last; row++) {
    const z = (row + .5) * cell - reach
    crossings.length = 0
    for (const ring of rings) {
      for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
        const z1 = ring[j + 1], z2 = ring[i + 1]
        if ((z1 > z) !== (z2 > z)) crossings.push(ring[j] + (z - z1) * (ring[i] - ring[j]) / (z2 - z1))
      }
    }
    crossings.sort((a, b) => a - b)
    for (let k = 0; k + 1 < crossings.length; k += 2) {
      const from = Math.max(0, Math.ceil((crossings[k] + reach) / cell - .5))
      const to = Math.min(size - 1, Math.floor((crossings[k + 1] + reach) / cell - .5))
      for (let col = from; col <= to; col++) cells[row * size + col] = value
    }
  }
}

/** Twice the area of a ring, positive when the ring turns from +x toward +z. */
export function signedArea(ring: Outline) {
  let sum = 0
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) sum += ring[j] * ring[i + 1] - ring[i] * ring[j + 1]
  return sum
}

/** A ring stored so that it turns from +x toward +z, whichever way the dataset drew it. */
export function oriented(ring: Outline): Outline {
  if (signedArea(ring) >= 0) return ring
  const flipped: Outline = []
  for (let i = ring.length - 2; i >= 0; i -= 2) flipped.push(ring[i], ring[i + 1])
  return flipped
}

export function insideRing(ring: Outline, x: number, z: number) {
  let inside = false
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    if ((ring[i + 1] > z) !== (ring[j + 1] > z)
      && x < ring[j] + (z - ring[j + 1]) * (ring[i] - ring[j]) / (ring[i + 1] - ring[j + 1])) inside = !inside
  }
  return inside
}

// The corners of the strip of ground that one segment of a ribbon covers.
function segmentQuad(x1: number, z1: number, x2: number, z2: number, half: number): Outline {
  const length = Math.hypot(x2 - x1, z2 - z1) || 1
  const nx = -(z2 - z1) / length * half, nz = (x2 - x1) / length * half
  return [x1 + nx, z1 + nz, x2 + nx, z2 + nz, x2 - nx, z2 - nz, x1 - nx, z1 - nz]
}

// Elevation in metres from a lattice, by Catmull-Rom interpolation along both axes.
function elevationSampler(grid: ElevationGrid) {
  const { nx, ny } = grid
  const heights = new Float32Array(nx * ny)
  for (let row = 0, i = 0; row < ny; row++) {
    let value = 0
    for (let col = 0; col < nx; col++, i++) heights[i] = (value = col ? value + grid.heights[i] : grid.heights[i]) / 10
  }
  const at = (col: number, row: number) => heights[clamp(row, 0, ny - 1) * nx + clamp(col, 0, nx - 1)]
  const spline = (a: number, b: number, c: number, d: number, t: number) =>
    b + .5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)))
  return {
    /** How far inside the lattice a point lies, in metres. Negative outside. */
    inside: (x: number, y: number) => Math.min(x - grid.x, grid.x + (nx - 1) * grid.step - x, y - grid.y, grid.y + (ny - 1) * grid.step - y),
    sample(x: number, y: number) {
      const u = (x - grid.x) / grid.step, v = (y - grid.y) / grid.step
      const col = Math.floor(u), row = Math.floor(v)
      const tu = u - col, tv = v - row
      const line = (r: number) => spline(at(col - 1, r), at(col, r), at(col + 1, r), at(col + 2, r), tu)
      return spline(line(row - 1), line(row), line(row + 1), line(row + 2), tv)
    },
  }
}

// The lowest land in Junction Hollow stays just above the water plane. The old half-scale relief
// obscured the drop under Pausch Bridge and the uphill approach to the Mall.
const LOW_GROUND = 250

/** Width of each rank of street in metres: service drive, side street, main street, avenue. */
const STREET_WIDTH = [4.6, 8.5, 11, 14.5]
const PATH_WIDTH = 3.2

export interface Plan {
  data: CampusData
  /** World units per metre on the ground, and per storey of a building. */
  unit: number
  storey: number
  /** World x and z of a position in the dataset's metres, and the way back. */
  toX: (east: number) => number
  toZ: (north: number) => number
  toEast: (x: number) => number
  toNorth: (z: number) => number
  /** A delta-coded line of the dataset as x, z pairs in world units. */
  outline: (line: Line) => Outline
  /** Separate points of the dataset as x, z pairs in world units. */
  spots: (spots: number[]) => Outline
  /** Height of the undeformed ground at a world position, from the elevation data. */
  ground: (x: number, z: number) => number
  /** Campus buildings first, in the order of the dataset, then the buildings around the campus. */
  blocks: Block[]
  roads: Ribbon[]
  paths: Ribbon[]
  lawns: Lawn[]
  /** 0 off a lawn, and otherwise one more than the kind of the lawn at a cell. */
  lawn: Raster<Uint8Array>
  /** 1 on a street, a drive, or a parking lot, 2 on a footpath, a plaza, or a court, and 0 elsewhere. */
  paved: Raster<Uint8Array>
  /** 0 on open ground, and otherwise one more than the index in `blocks` of the building at a cell. */
  solid: Raster<Uint16Array>
  /** Height of the roof over a point, or -Infinity on open ground. */
  roofAt: (x: number, z: number) => number
}

let cached: Plan | undefined

/** Decode the dataset. The result is the same for every seed, so it is built once and kept. */
export function campusPlan(data: CampusData): Plan {
  if (cached?.data === data) return cached
  const { frame } = data
  const unit = TERRAIN_WORLD_SIZE / frame.span
  // A storey of 4.2 m drawn at 1.27 times the ground scale.
  const storey = 4.2 * 1.27 * unit
  const toX = (east: number) => (east - frame.x) * unit
  const toZ = (north: number) => (frame.y - north) * unit
  const toEast = (x: number) => x / unit + frame.x
  const toNorth = (z: number) => frame.y - z / unit
  const outline = (line: Line) => {
    const out: Outline = []
    let east = 0, north = 0
    for (let i = 0; i < line.length; i += 2) out.push(toX((east += line[i]) / 10), toZ((north += line[i + 1]) / 10))
    return out
  }
  const spots = (list: number[]) => list.map((value, i) => (i % 2 ? toZ(value / 10) : toX(value / 10)))

  // The fine lattice covers the campus, and the coarse one carries the land on to the horizon. The two are
  // blended over the outer 80 m of the fine lattice.
  const inner = elevationSampler(data.dem.inner), outer = elevationSampler(data.dem.outer)
  const ground = (x: number, z: number) => {
    const east = toEast(x), north = toNorth(z)
    const share = smoothstep(0, 80, inner.inside(east, north))
    const metres = share >= 1 ? inner.sample(east, north)
      : share <= 0 ? outer.sample(east, north) : lerp(outer.sample(east, north), inner.sample(east, north), share)
    return .1 + Math.max(0, metres - LOW_GROUND) * unit * .8
  }

  // Every ring is stored turning the same way, which the roofs rely on to find the inside of a wall.
  const turned = (line: Line) => oriented(outline(line))
  // Above-grade levels in CMU's building inventory (2022 master plan, Appendix E). Wean has five
  // lower levels against the hill. Counting all nine above the hollow overwhelms the Mall.
  const levels: Record<string, number> = { CFA: 5, BH: 4, MM: 3, MOR: 7, MOE: 5, CYH: 3, POS: 4 }
  const blockOf = (rings: Outline[], floors: number, code?: string): Omit<Block, 'campus' | 'context'> => {
    const wall = rings[0]
    let base = Infinity, high = -Infinity, x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
    for (let i = 0, j = wall.length - 2; i < wall.length; j = i, i += 2) {
      const a = ground(wall[i], wall[i + 1]), b = ground((wall[i] + wall[j]) / 2, (wall[i + 1] + wall[j + 1]) / 2)
      base = Math.min(base, a, b)
      high = Math.max(high, a, b)
      x0 = Math.min(x0, wall[i]); x1 = Math.max(x1, wall[i])
      z0 = Math.min(z0, wall[i + 1]); z1 = Math.max(z1, wall[i + 1])
    }
    // Hillside halls have a lower entrance in the hollow and at least two storeys on the uphill side.
    if (code === 'WEH' || code === 'TEP') floors = 4 + Math.round((high - base) / storey)
    else if (code === 'DH') floors = Math.min(6, 4 + Math.round((high - base) / storey))
    else if (code) floors = levels[code] ?? floors
    const top = Math.max(base + floors * storey, high + Math.min(2, floors) * storey)
    return { rings, floors, base, top, x: (x0 + x1) / 2, z: (z0 + z1) / 2, radius: Math.hypot(x1 - x0, z1 - z0) / 2 }
  }
  const blocks: Block[] = []
  for (const campus of data.buildings) {
    // A later ring that starts inside the first is a courtyard. Any other is a separate part of the building.
    const rings = campus.rings.map(turned)
    const yards = rings.slice(1).filter(ring => insideRing(rings[0], ring[0], ring[1]))
    blocks.push({ campus, ...blockOf([rings[0], ...yards], campus.floors, campus.code) })
    for (const part of rings.slice(1)) if (!yards.includes(part)) blocks.push({ campus, ...blockOf([part], campus.floors, campus.code) })
  }
  for (const context of data.context) blocks.push({ context, ...blockOf(context.rings.map(turned), context.floors) })

  const reach = WALK_HALF_SIZE + 24
  const size = 512
  const solid = createRaster(new Uint16Array(size * size), size, reach)
  blocks.forEach((block, index) => fillRings(solid, block.rings, index + 1))
  const lawns: Lawn[] = data.lawns.map(lawn => ({ rings: lawn.rings.map(outline), kind: lawn.kind, name: lawn.name }))
  const lawn = createRaster(new Uint8Array(size * size), size, reach)
  // Parkland is filled first, so a named lawn or a wood inside a park keeps its own kind.
  for (const kind of [3, 0, 2, 1]) for (const green of lawns) if (green.kind === kind) fillRings(lawn, green.rings, kind + 1)

  const roads: Ribbon[] = data.roads.filter(road => !road.tunnel).map(road => ({
    line: outline(road.line), width: STREET_WIDTH[road.rank] * unit, rank: road.rank, name: road.name, bridge: !!road.bridge,
  }))
  const paths: Ribbon[] = data.paths.map(path => ({
    line: outline(path.line), width: PATH_WIDTH * unit, rank: -1, name: path.name, steps: !!path.steps, bridge: !!path.bridge,
  }))
  const paved = createRaster(new Uint8Array(size * size), size, reach)
  const stamp = (ribbon: Ribbon, value: number) => {
    const { line, width } = ribbon
    for (let i = 0; i + 3 < line.length; i += 2) fillRings(paved, [segmentQuad(line[i], line[i + 1], line[i + 2], line[i + 3], width / 2 + .1)], value)
  }
  for (const ring of data.parking) fillRings(paved, [outline(ring)], 1)
  for (const road of roads) if (!road.bridge) stamp(road, 1)
  for (const ring of data.plazas) fillRings(paved, [outline(ring)], 2)
  for (const court of data.courts) fillRings(paved, [outline(court.ring)], 2)
  if (data.track.length) fillRings(paved, data.track.map(outline), 2)
  for (const path of paths) if (!path.bridge) stamp(path, 2)

  const roofAt = (x: number, z: number) => {
    const index = cellAt(solid, x, z)
    return index ? blocks[index - 1].top : -Infinity
  }
  cached = { data, unit, storey, toX, toZ, toEast, toNorth, outline, spots, ground, blocks, roads, paths, lawns, lawn, paved, solid, roofAt }
  return cached
}

/** How much of the ground at a point is lawn, from 0 to 1, read with soft edges from the lawn raster. */
export function lawnShare(plan: Plan, x: number, z: number) {
  const { lawn } = plan
  const u = (x + lawn.reach) / lawn.cell - .5, v = (z + lawn.reach) / lawn.cell - .5
  const col = Math.floor(u), row = Math.floor(v)
  if (col < 0 || row < 0 || col >= lawn.size - 1 || row >= lawn.size - 1) return -1
  const at = (c: number, r: number) => {
    const kind = lawn.cells[r * lawn.size + c]
    return kind === 0 ? 0 : kind === 2 ? .3 : 1
  }
  const tu = u - col, tv = v - row
  return lerp(lerp(at(col, row), at(col + 1, row), tu), lerp(at(col, row + 1), at(col + 1, row + 1), tu), tv)
}

/**
 * Write height, moisture, drainage, and meadow at a world position, in the layout of WorldField.sample. Meadow is
 * 1 on a lawn and a third in woodland. Beyond the raster, where the dataset names no lawns, broad patches of
 * noise stand in for the parks and yards of the city.
 */
export function sampleCampus(plan: Plan, x: number, z: number, out: Float32Array | number[], o: number) {
  const share = lawnShare(plan, x, z)
  const woods = cellAt(plan.lawn, x, z) === 2
  out[o] = plan.ground(x, z)
  out[o + 1] = woods ? .5 : .25
  out[o + 2] = 0
  out[o + 3] = share >= 0 ? share : .35 * smoothstep(.1, .5, noise2(x * .012 + 31, z * .012 - 17))
}
