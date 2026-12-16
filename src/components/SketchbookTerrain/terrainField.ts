// The baked form of a world: the height grid of the playable square, the rings of terrain around it, the far
// trees on those rings, and the sunlight that reaches each grid vertex. Everything here is computed once per world
// from the continuous shape in worldShape.ts, on the worker when one is available.
import { clamp, cnoise, mulberry32, remapNoise, saturate, smoothstep } from './terrainNoise.ts'
import { TERRAIN_HALF_SIZE, TERRAIN_WORLD_SIZE, createWorldField, type WorldField } from './worldShape.ts'
import { WATER_LEVEL, type World } from './worlds.ts'

export { clamp, cnoise, remapNoise } from './terrainNoise.ts'
export { TERRAIN_HALF_SIZE, TERRAIN_WORLD_SIZE } from './worldShape.ts'

/** Every field except height is a 0..1 mask. */
export interface TerrainSample {
  height: number
  moisture: number
  drainage: number
  meadow: number
  slope: number
  rocky: number
  forest: number
}

// Four interleaved components per vertex, in the same row order as PlaneGeometry. The count is a multiple of
// OCCLUSION_STRIDE, which lets bakeOcclusion work on a coarser lattice of the same vertices.
export const TERRAIN_SEGMENTS = 144
const N = TERRAIN_SEGMENTS
const SIZE = N + 1
const STRIDE = SIZE * 4
const STEP = TERRAIN_WORLD_SIZE / N
const HALF = TERRAIN_HALF_SIZE

// Callers that pass no world get Cedar Lake with seed 0.
const DEFAULT_WORLD: World = { kind: 0, seed: 0 }
let defaultField: WorldField | undefined
const scratch = [0, 0, 0, 0]

function sampleDefault(x: number, z: number) {
  defaultField ??= createWorldField(DEFAULT_WORLD)
  defaultField.sample(x, z, scratch, 0)
  return scratch
}

/** Sample a world's shape at every vertex of the playable grid. Rows run from -z to +z. */
export function bakeGrid(field: WorldField) {
  const data = new Float32Array(STRIDE * SIZE)
  for (let row = 0; row < SIZE; row++) {
    for (let col = 0; col < SIZE; col++) {
      field.sample(col * STEP - HALF, row * STEP - HALF, data, row * STRIDE + col * 4)
    }
  }
  return data
}

export function bakeTerrain(world: World = DEFAULT_WORLD) {
  return bakeGrid(createWorldField(world))
}

// Match the two triangles of each mesh cell, including the last row and column.
export function sampleGrid(data: Float32Array, x: number, z: number, channel = 0) {
  const u = clamp((x + TERRAIN_HALF_SIZE) * TERRAIN_SEGMENTS / TERRAIN_WORLD_SIZE, 0, TERRAIN_SEGMENTS)
  const v = clamp((z + TERRAIN_HALF_SIZE) * TERRAIN_SEGMENTS / TERRAIN_WORLD_SIZE, 0, TERRAIN_SEGMENTS)
  const col = Math.min(Math.floor(u), TERRAIN_SEGMENTS - 1)
  const row = Math.min(Math.floor(v), TERRAIN_SEGMENTS - 1)
  const i = row * STRIDE + col * 4 + channel
  const dx = u - col, dz = v - row
  if (dx + dz <= 1) return data[i] * (1 - dx - dz) + data[i + 4] * dx + data[i + STRIDE] * dz
  return data[i + STRIDE + 4] * (dx + dz - 1) + data[i + 4] * (1 - dz) + data[i + STRIDE] * (1 - dx)
}

// Rise over run from central differences. With `outer`, a point outside the square reads the rings.
function sampleTerrainSlope(x: number, z: number, grid?: Float32Array, outer?: OuterTerrain): number {
  const epsilon = 1.3
  const at = (px: number, pz: number) => (outer && outerHeight(outer, px, pz)) ?? getTerrainHeight(px, pz, grid)
  return Math.hypot(at(x + epsilon, z) - at(x - epsilon, z), at(x, z + epsilon) - at(x, z - epsilon)) / (epsilon * 2)
}

/** Height from a baked grid. Without a grid, the shape of the default world is evaluated directly. */
export function getTerrainHeight(x: number, z: number, grid?: Float32Array): number {
  return grid ? sampleGrid(grid, x, z) : sampleDefault(x, z)[0]
}

/**
 * Height plus the surface attributes that decide where plants, rocks, and animals are placed. With `outer`, a point
 * outside the square is read from the rings around it. Without it, such a point takes the values at the edge.
 */
export function getTerrainSample(x: number, z: number, grid?: Float32Array, outer?: OuterTerrain): TerrainSample {
  let height: number, moisture: number, drainage: number, meadow: number
  if (outer && outerCell(x, z)) {
    height = cellValue(outer.positions, 3, 1)
    moisture = cellValue(outer.field, 4, 1)
    drainage = cellValue(outer.field, 4, 2)
    meadow = cellValue(outer.field, 4, 3)
  } else if (grid) {
    height = sampleGrid(grid, x, z)
    moisture = sampleGrid(grid, x, z, 1)
    drainage = sampleGrid(grid, x, z, 2)
    meadow = sampleGrid(grid, x, z, 3)
  } else {
    [height, moisture, drainage, meadow] = sampleDefault(x, z)
  }
  const water = saturate(
    (1 - smoothstep(-2.2, 0.9, height)) * smoothstep(0.28, 0.64, moisture + drainage * 0.28),
  )
  const slope = saturate(sampleTerrainSlope(x, z, grid, outer) * 0.94)
  const openMeadow = meadow * (1 - water * 0.8)
  const rocky = saturate(slope * 1.16 + smoothstep(5.5, 15.8, height) * 0.42 - moisture * 0.24 - water * 0.26)
  const forest = saturate(
    0.58 + moisture * 0.5 - openMeadow * 0.34 - rocky * 0.58 - smoothstep(11.0, 16.0, height) * 0.32 - water * 1.02,
  )

  return { height, moisture, drainage, meadow: openMeadow, slope, rocky, forest }
}

/** How strongly a spot favours trees. The pines grow where this is high, and the tree perch looks for the same. */
export function forestDensity(sample: TerrainSample, x: number, z: number) {
  return sample.forest * 0.72 + remapNoise(cnoise(x * 0.045 + 14.0, z * 0.045 - 3.0)) * 0.38 - sample.slope * 0.42
}

// Centred differences on the baked grid. Store the slopes in world X/Z so
// the vertex shader can add the brush slope before lighting the surface.
export function terrainSlopes(field: Float32Array) {
  const size = TERRAIN_SEGMENTS + 1
  const slopes = new Float32Array(size * size * 2)
  const step = TERRAIN_WORLD_SIZE / TERRAIN_SEGMENTS
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      const i = row * size + col
      const left = col > 0 ? i - 1 : i
      const right = col + 1 < size ? i + 1 : i
      const up = row > 0 ? i - size : i
      const down = row + 1 < size ? i + size : i
      slopes[i * 2] = (field[right * 4] - field[left * 4]) / ((right - left) * step)
      slopes[i * 2 + 1] = (field[down * 4] - field[up * 4]) / ((down - up) * step / size)
    }
  }
  return slopes
}

/** The terrain around the playable square, as rings of vertices that fan out from its edge. */
export interface OuterTerrain {
  /** xyz per vertex, ring by ring outward. Ring 0 is the edge of the grid. */
  positions: Float32Array
  /** Height, moisture, drainage, and meadow per vertex. */
  field: Float32Array
  indices: Uint32Array
  /** Vertices per ring, 4 * TERRAIN_SEGMENTS. */
  ringSize: number
  rings: number
  /** x, y, z, and scale per far tree, nearest to the origin first. */
  trees: Float32Array
}

const RING_SIZE = 4 * N
/** How far the last ring is pushed out from the edge of the square. */
export const OUTER_REACH = 290
/** How far past the edge of the square a visitor can walk. */
export const WALK_REACH = 60
/** Half the side of the square that a visitor can walk in: the playable square and a band of the land around it. */
export const WALK_HALF_SIZE = TERRAIN_HALF_SIZE + WALK_REACH
/** Spacing of the rings that carry the walkable band, which is two cells of the grid. */
export const RING_STEP = STEP * 2
/** The number of evenly spaced rings. They reach the corners of the walkable square, which lie farthest out. */
export const BAND_RINGS = Math.ceil(WALK_REACH * Math.SQRT2 / RING_STEP)

/**
 * Distance of each ring from the edge of the square. The band that a visitor can walk on has a ring every
 * RING_STEP units, so the ground there is nearly as fine as the grid. Beyond it the steps grow by a quarter each
 * ring and level off at about eighteen units, which keeps the shape of the far peaks.
 */
export const RING_DISTANCES = (() => {
  const band = BAND_RINGS * RING_STEP
  const distances = Array.from({ length: BAND_RINGS + 1 }, (_, k) => k * RING_STEP)
  const far: number[] = []
  for (let k = 1, d = band; d < OUTER_REACH - 9; k++) far.push(d += Math.min(RING_STEP * 1.24 ** k, 18))
  const scale = (OUTER_REACH - band) / (far[far.length - 1] - band)
  return distances.concat(far.map(distance => band + (distance - band) * scale))
})()
const RINGS = RING_DISTANCES.length

// The ring that starts at or before each whole distance, so a lookup does not search the list.
const RING_AT = new Uint8Array(OUTER_REACH + 1)
for (let d = 0, k = 0; d <= OUTER_REACH; d++) {
  while (k < RINGS - 2 && RING_DISTANCES[k + 1] <= d) k++
  RING_AT[d] = k
}

/**
 * Build the rings from a world's shape. Vertex i of every ring lies on the line from the origin through
 * perimeter vertex i, and the perimeter runs along the -z edge toward +x, then down the +x edge, back along the
 * +z edge, and up the -x edge. Ring 0 copies the grid's own edge, so the two meshes share those vertices.
 */
export function bakeOuterTerrain(field: WorldField, grid: Float32Array, horizonStride = 1): OuterTerrain {
  const positions = new Float32Array(RING_SIZE * RINGS * 3)
  const data = new Float32Array(RING_SIZE * RINGS * 4)
  // Keep every sample for sunlight and height queries. A gentler skyline can connect fewer rings
  // beyond the farthest walkable corner, with exactly the same shared edge and near terrain.
  const bands = BAND_RINGS + Math.ceil((RINGS - 1 - BAND_RINGS) / horizonStride)
  const indices = new Uint32Array(RING_SIZE * bands * 6)
  for (let i = 0; i < RING_SIZE; i++) {
    const j = i % N
    const t = HALF * (2 * j / N - 1)
    const side = Math.floor(i / N)
    const x = [t, HALF, -t, -HALF][side]
    const z = [-HALF, t, HALF, -t][side]
    const col = [j, N, N - j, 0][side]
    const row = [0, j, N, N - j][side]
    const reach = Math.hypot(x, z)
    for (let ring = 0; ring < RINGS; ring++) {
      const v = ring * RING_SIZE + i
      const scale = 1 + RING_DISTANCES[ring] / reach
      if (ring === 0) data.set(grid.subarray(row * STRIDE + col * 4, row * STRIDE + col * 4 + 4), v * 4)
      else field.sample(x * scale, z * scale, data, v * 4)
      positions[v * 3] = x * scale
      positions[v * 3 + 1] = data[v * 4]
      positions[v * 3 + 2] = z * scale
    }
  }
  for (let band = 0, ring = 0; band < bands; band++) {
    const next = Math.min(RINGS - 1, ring + (ring < BAND_RINGS ? 1 : horizonStride))
    const step = (next - ring) * RING_SIZE
    for (let i = 0; i < RING_SIZE; i++) {
      const a = ring * RING_SIZE + i, b = ring * RING_SIZE + (i + 1) % RING_SIZE
      indices.set([a, b, a + step, b, b + step, a + step], (band * RING_SIZE + i) * 6)
    }
    ring = next
  }
  return { positions, field: data, indices, ringSize: RING_SIZE, rings: RINGS, trees: new Float32Array(0) }
}

// outerCell leaves the cell that holds a point here: the two perimeter indices, the inner ring, and the weights.
let cellA = 0
let cellB = 0
let cellRing = 0
let cellAcross = 0
let cellOut = 0

/** Find the ring cell that holds a point outside the square. Returns false inside the square. */
function outerCell(x: number, z: number) {
  const ax = Math.abs(x)
  const az = Math.abs(z)
  const reach = Math.max(ax, az)
  if (reach <= HALF) return false
  const px = x * HALF / reach
  const pz = z * HALF / reach
  const along = az >= ax
    ? (z < 0 ? (px + HALF) / STEP : 2 * N + (HALF - px) / STEP)
    : (x > 0 ? N + (pz + HALF) / STEP : 3 * N + (HALF - pz) / STEP)
  const whole = Math.floor(along)
  cellA = whole % RING_SIZE
  cellB = (whole + 1) % RING_SIZE
  cellAcross = along - whole
  const distance = Math.min(Math.hypot(px, pz) * (reach / HALF - 1), OUTER_REACH)
  let ring = RING_AT[distance | 0]
  while (ring < RINGS - 2 && RING_DISTANCES[ring + 1] <= distance) ring++
  cellRing = ring
  cellOut = (distance - RING_DISTANCES[ring]) / (RING_DISTANCES[ring + 1] - RING_DISTANCES[ring])
  return true
}

// The value at the point that outerCell located. A ring cell is drawn as two triangles that meet along the
// diagonal from its inner far corner to its outer near corner, and each triangle is interpolated by itself, so the
// result lies on the drawn surface.
function cellValue(data: Float32Array, stride: number, offset: number) {
  const near = cellRing * RING_SIZE
  const far = near + RING_SIZE
  const a = data[(near + cellA) * stride + offset]
  const b = data[(near + cellB) * stride + offset]
  const c = data[(far + cellA) * stride + offset]
  if (cellAcross + cellOut <= 1) return a + (b - a) * cellAcross + (c - a) * cellOut
  const d = data[(far + cellB) * stride + offset]
  return d + (c - d) * (1 - cellAcross) + (b - d) * (1 - cellOut)
}

/**
 * Height of the outer terrain at a point outside the square, interpolated on the rings. Points beyond the last
 * ring take its height. Returns undefined inside the square, where the grid has the height.
 */
export function outerHeight(outer: OuterTerrain, x: number, z: number) {
  return outerCell(x, z) ? cellValue(outer.positions, 3, 1) : undefined
}

/** bakeOcclusion marches a ray from every vertex whose row and column are multiples of this. */
const OCCLUSION_STRIDE = 4
// A shadow ray starts this far above the surface, so a slope does not shade itself.
const SHADE_LIFT = .12
// A blocker darkens a vertex in proportion to how far it stands above the ray. Full shadow takes this much
// height at the vertex and more with distance, which widens the edge of a far shadow.
const SHADE_SOFT = .45
const SHADE_SPREAD = .02
const heights = new Float32Array(SIZE * SIZE)

/**
 * Sunlight on every grid vertex: 1 is fully lit and 0 is fully shadowed by the terrain inside the square. Each
 * vertex marches toward the sun with growing steps and stops when the ray clears the highest ground, leaves the
 * square, or is fully blocked.
 *
 * @param heightAt Terrain height at a world position. It is called once per grid vertex.
 * @param sun Unit vector from the ground toward the sun.
 * @param occlusion Sunlight left by the terrain outside the square, from `bakeOcclusion`. The result is the
 *   smaller of the two values.
 * @param out Receives the result. A new array is made when it is omitted.
 */
export function bakeShade(
  heightAt: (x: number, z: number) => number,
  sun: readonly [number, number, number],
  occlusion?: Float32Array,
  out = new Float32Array(SIZE * SIZE),
) {
  let top = -Infinity
  for (let row = 0, i = 0; row < SIZE; row++) {
    for (let col = 0; col < SIZE; col++, i++) {
      const height = heightAt(col * STEP - HALF, row * STEP - HALF)
      heights[i] = height
      if (height > top) top = height
    }
  }
  const flat = Math.hypot(sun[0], sun[2])
  // A sun straight overhead casts no terrain shadow, and a sun below the horizon lights nothing.
  if (sun[1] <= 0 || flat < 1e-6) {
    for (let i = 0; i < out.length; i++) out[i] = sun[1] > 0 ? occlusion?.[i] ?? 1 : 0
    return out
  }
  // Columns and rows crossed, and height gained, per world unit travelled toward the sun.
  const du = sun[0] / flat / STEP
  const dv = sun[2] / flat / STEP
  const rise = sun[1] / flat
  for (let row = 0, i = 0; row < SIZE; row++) {
    for (let col = 0; col < SIZE; col++, i++) {
      let light = occlusion ? occlusion[i] : 1
      if (light > 0) {
        const base = heights[i] + SHADE_LIFT
        let block = 0
        for (let t = 1; ; t = t * 1.045 + .9) {
          const y = base + t * rise
          if (y > top) break
          const u = col + du * t
          const v = row + dv * t
          if (u < 0 || v < 0 || u > N || v > N) break
          const c = u < N ? u | 0 : N - 1
          const r = v < N ? v | 0 : N - 1
          const k = r * SIZE + c
          const fu = u - c
          const near = heights[k] + (heights[k + 1] - heights[k]) * fu
          const far = heights[k + SIZE] + (heights[k + SIZE + 1] - heights[k + SIZE]) * fu
          const over = (near + (far - near) * (v - r) - y) / (SHADE_SOFT + t * SHADE_SPREAD)
          if (over > block) {
            block = over
            if (block >= 1) break
          }
        }
        if (block > 0) light = Math.min(light, 1 - smoothstep(0, 1, block))
      }
      out[i] = light
    }
  }
  return out
}

/**
 * Sunlight on every grid vertex after the terrain outside the square has cast its shadows, on the same 0..1 scale
 * as `bakeShade`. The grid itself casts nothing here, so the result stays valid while the visitor sculpts.
 *
 * A far range casts a shadow with a wide, soft edge, so the rays are marched from every fourth vertex of every
 * fourth row and the vertices between are interpolated.
 */
export function bakeOcclusion(outer: OuterTerrain, grid: Float32Array, sun: readonly [number, number, number]) {
  const out = new Float32Array(SIZE * SIZE).fill(1)
  const flat = Math.hypot(sun[0], sun[2])
  if (sun[1] <= 0 || flat < 1e-6) return sun[1] > 0 ? out : out.fill(0)
  const dx = sun[0] / flat
  const dz = sun[2] / flat
  const rise = sun[1] / flat
  let top = -Infinity
  for (let v = RING_SIZE; v < RING_SIZE * RINGS; v++) top = Math.max(top, outer.positions[v * 3 + 1])
  for (let row = 0; row < SIZE; row += OCCLUSION_STRIDE) {
    for (let col = 0; col < SIZE; col += OCCLUSION_STRIDE) {
      const i = row * SIZE + col
      const x = col * STEP - HALF
      const z = row * STEP - HALF
      const base = grid[i * 4] + SHADE_LIFT
      // Distance along the ray to the edge of the square.
      const exit = Math.min(
        dx > 0 ? (HALF - x) / dx : dx < 0 ? (-HALF - x) / dx : Infinity,
        dz > 0 ? (HALF - z) / dz : dz < 0 ? (-HALF - z) / dz : Infinity,
      )
      let block = 0
      for (let s = .6; ; s = s * 1.06 + 1.2) {
        const t = exit + s
        const y = base + t * rise
        if (y > top) break
        const px = x + dx * t
        const pz = z + dz * t
        if (!outerCell(px, pz)) continue
        const over = (cellValue(outer.positions, 3, 1) - y) / (SHADE_SOFT + t * SHADE_SPREAD)
        if (over > block) {
          block = over
          if (block >= 1) break
        }
        if (cellRing === RINGS - 2 && cellOut >= 1) break
      }
      if (block > 0) out[i] = 1 - smoothstep(0, 1, block)
    }
  }
  // Fill the columns between the marched ones, then the rows between the marched rows.
  for (let row = 0; row < SIZE; row += OCCLUSION_STRIDE) {
    for (let col = 0; col < SIZE; col++) {
      const part = col % OCCLUSION_STRIDE
      if (!part) continue
      const from = row * SIZE + col - part
      out[row * SIZE + col] = out[from] + (out[from + OCCLUSION_STRIDE] - out[from]) * part / OCCLUSION_STRIDE
    }
  }
  for (let row = 0; row < SIZE; row++) {
    const part = row % OCCLUSION_STRIDE
    if (!part) continue
    for (let col = 0; col < SIZE; col++) {
      const from = (row - part) * SIZE + col
      out[row * SIZE + col] = out[from] + (out[from + OCCLUSION_STRIDE * SIZE] - out[from]) * part / OCCLUSION_STRIDE
    }
  }
  return out
}

/** The most far trees a world carries. A phone can draw a prefix of the list, which holds the nearest trees. */
export const FAR_TREE_LIMIT = 900
// Per kind: how many trees, how likely a suitable spot grows one, and the height where the trees stop.
const FAR_FOREST = [
  { count: 900, density: 1, treeLine: 27 },
  { count: 210, density: .3, treeLine: 13 },
  { count: 500, density: .8, treeLine: 16 },
]
/** Far trees grow within this distance of the edge of the square. */
const FAR_TREE_REACH = 72

/**
 * Scatter trees over the outer terrain near the square: above the water, off the steep faces, and below the tree
 * line of the world's kind. Returns x, y, z, and scale per tree, sorted nearest to the origin first.
 */
export function scatterFarTrees(world: World, outer: OuterTerrain) {
  const forest = FAR_FOREST[world.kind] ?? FAR_FOREST[0]
  const rng = mulberry32(Math.imul(world.seed | 0, 0x2545f491) ^ (world.kind + 11))
  // One tree per three-unit cell keeps crowns from stacking.
  const cells = Math.ceil((TERRAIN_WORLD_SIZE + 2 * FAR_TREE_REACH + 2) / 3)
  const taken = new Uint8Array(cells * cells)
  const found: number[][] = []
  const count = Math.min(forest.count, FAR_TREE_LIMIT)
  for (let tries = count * 9; tries > 0 && found.length < count; tries--) {
    // Pick a point on the perimeter, then a distance out that is weighted toward the wider far end of the band.
    const edge = rng() * RING_SIZE
    const j = edge % N
    const t = HALF * (2 * j / N - 1)
    const side = Math.floor(edge / N)
    const px = [t, HALF, -t, -HALF][side]
    const pz = [-HALF, t, HALF, -t][side]
    const reach = Math.hypot(px, pz)
    const distance = Math.sqrt(rng() * ((reach + FAR_TREE_REACH) ** 2 - (reach + 1.5) ** 2) + (reach + 1.5) ** 2) - reach
    const x = px * (1 + distance / reach)
    const z = pz * (1 + distance / reach)
    const roll = rng()
    const size = rng()
    if (!outerCell(x, z)) continue
    const y = cellValue(outer.positions, 3, 1)
    if (y < WATER_LEVEL + .5 || y > forest.treeLine) continue

    // Slope from the four corners of the ring cell.
    const p = outer.positions
    const near = cellRing * RING_SIZE
    const far = near + RING_SIZE
    const a = p[(near + cellA) * 3 + 1], b = p[(near + cellB) * 3 + 1]
    const c = p[(far + cellA) * 3 + 1], d = p[(far + cellB) * 3 + 1]
    const outward = ((c + d) - (a + b)) / 2 / (RING_DISTANCES[cellRing + 1] - RING_DISTANCES[cellRing])
    const sideways = ((b + d) - (a + c)) / 2 / Math.hypot(
      p[(far + cellB) * 3] - p[(far + cellA) * 3], p[(far + cellB) * 3 + 2] - p[(far + cellA) * 3 + 2])
    const slope = Math.hypot(outward, sideways)
    if (slope > .85) continue

    const moisture = cellValue(outer.field, 4, 1)
    const drainage = cellValue(outer.field, 4, 2)
    const meadow = cellValue(outer.field, 4, 3)
    const cover = forest.density * (.5 + moisture * .7 - meadow * .55 - drainage * .5 - slope * .35)
      * (1 - smoothstep(forest.treeLine - 6, forest.treeLine, y))
    if (roll > cover) continue
    const cell = Math.floor((z + cells * 1.5) / 3) * cells + Math.floor((x + cells * 1.5) / 3)
    if (taken[cell]) continue
    taken[cell] = 1
    found.push([x, y, z, .9 + size * .9])
  }
  found.sort((m, n) => (m[0] * m[0] + m[2] * m[2]) - (n[0] * n[0] + n[2] * n[2]))
  return new Float32Array(found.flat())
}
