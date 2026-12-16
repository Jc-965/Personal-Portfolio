import { EXPLORE_PERCHES, createExploreState } from './sketchbookCamera.ts'
import { activeWorld, terrainGrid, worldLayout } from './terrainCache.ts'
import * as THREE from 'three'
import { forestDensity, getTerrainSample, TERRAIN_HALF_SIZE, TERRAIN_WORLD_SIZE, type TerrainSample } from './terrainField.ts'
import { clearings, inside } from './region.ts'
import { footings } from './worldLayout.ts'
import { campusFor } from './campus/gate.ts'

export { forestDensity }

export interface PlacedObject {
  /** On the undeformed terrain surface. */
  position: THREE.Vector3
  /** Yaw in radians. */
  rotation: number
  scale: number
  sample: TerrainSample
}

export interface PlacementOptions {
  count: number
  /** Full width of the sampled area along x and z, centred on the origin. */
  rangeX: number
  rangeZ: number
  /** Minimum distance between two objects of the same kind. */
  minDist: number
  seed: number
  maxAttemptsMultiplier?: number
  scaleRange?: [number, number]
  filter?: (sample: TerrainSample, x: number, z: number, rand: () => number) => boolean
}

/**
 * Lehmer generator in [0, 1). Every position in the world comes from this sequence, so a change here moves
 * every object.
 */
export function placementRandom(seed: number) {
  let s = seed
  return () => {
    s = (s * 16807) % 2147483647
    return s / 0x7fffffff
  }
}

/**
 * Scatters up to `count` objects by rejection sampling. A random point is kept when the terrain there passes
 * `filter` and no earlier point is closer than `minDist`. The result can be shorter than `count` when the
 * attempts run out.
 */
export function createPlacements({
  count,
  rangeX,
  rangeZ,
  minDist,
  seed,
  maxAttemptsMultiplier = 70,
  scaleRange = [0.85, 1.45],
  filter,
}: PlacementOptions): PlacedObject[] {
  const rand = placementRandom(seed + activeWorld().seed * 137)
  const placed: PlacedObject[] = []
  const maxAttempts = count * maxAttemptsMultiplier
  let attempts = 0

  while (placed.length < count && attempts < maxAttempts) {
    attempts += 1
    const x = (rand() - 0.5) * rangeX
    const z = (rand() - 0.5) * rangeZ
    const sample = getTerrainSample(x, z, terrainGrid())
    if (filter && !filter(sample, x, z, rand)) continue

    const tooClose = placed.some(item => Math.hypot(item.position.x - x, item.position.z - z) < minDist)
    if (tooClose) continue

    placed.push({
      position: new THREE.Vector3(x, sample.height, z),
      rotation: rand() * Math.PI * 2,
      scale: THREE.MathUtils.lerp(scaleRange[0], scaleRange[1], rand()),
      sample,
    })
    // Each placed object consumes one more number. Skipping it would shift every later placement.
    rand()
  }

  return placed
}

// Keep the pines off the walk in front of every perch of the current world and clear of every landmark. A phone
// gets under a third of the trees.
export function placePines(isMobile: boolean) {
  // The trees of the campus stand where the map puts them.
  const campus = campusFor(activeWorld())
  if (campus) return campus.trees(isMobile)
  const trails = EXPLORE_PERCHES.map((_, i) => createExploreState(i))
  const solid = worldLayout().sites.flatMap(footings)
  const open = clearings()
  const desert = activeWorld().kind === 1
  return createPlacements({
    count: desert ? (isMobile ? 22 : 86) : (isMobile ? 48 : 160),
    rangeX: TERRAIN_WORLD_SIZE - 12,
    rangeZ: TERRAIN_WORLD_SIZE - 12,
    minDist: isMobile ? 4.4 : 3.8,
    seed: 12345,
    scaleRange: [0.95, 1.7],
    filter: (sample, x, z) => (
      sample.height > -.18 &&
      trails.every(trail => {
        const dx = x - trail.x, dz = z - trail.z
        const along = Math.min(11, Math.max(0, dx * Math.sin(trail.yaw) - dz * Math.cos(trail.yaw)))
        return Math.hypot(dx - along*Math.sin(trail.yaw), dz + along*Math.cos(trail.yaw)) > 2.7
      }) &&
      solid.every(footing => Math.hypot(x - footing.x, z - footing.z) > footing.radius + 2.4) &&
      !inside(open, x, z) &&
      sample.height < 11.2 &&
      sample.slope < 0.82 &&
      sample.meadow < 0.84 &&
      forestDensity(sample, x, z) > (desert ? .54 : .7)
    ),
  })
}

// Stamp shadows once onto the plane's vertices. Rows run from -z to +z. The shade moves
// with the sculpted surface without a shadow map or a second pass over the forest.
export function canopyShade(trees: Pick<PlacedObject, 'position' | 'scale'>[], segments: number) {
  const stride = segments + 1
  const step = TERRAIN_WORLD_SIZE / segments
  const shade = new Float32Array(stride * stride)
  for (const { position, scale } of trees) {
    const cx = (position.x + TERRAIN_HALF_SIZE) / step
    const cz = (position.z + TERRAIN_HALF_SIZE) / step
    const radius = Math.ceil(5.5 * scale / step)
    for (let z = Math.max(0, Math.ceil(cz - radius)); z <= Math.min(segments, cz + radius); z++) {
      for (let x = Math.max(0, Math.ceil(cx - radius)); x <= Math.min(segments, cx + radius); x++) {
        const dx = (x - cx) * step / scale
        const dz = (z - cz) * step / scale
        const along = -.66 * dx + .75 * dz
        const across = .75 * dx + .66 * dz
        const crown = 1 - ((along - 2.2) / 3) ** 2 - (across / 1.3) ** 2
        const trunk = 1 - .6 * (dx * dx + dz * dz)
        const index = z * stride + x
        shade[index] = Math.max(shade[index], trunk, crown)
      }
    }
  }
  return shade
}
