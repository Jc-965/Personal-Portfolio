import * as THREE from 'three'
import { getTerrainSample, type TerrainSample } from './terrainField.ts'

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
  const rand = placementRandom(seed)
  const placed: PlacedObject[] = []
  const maxAttempts = count * maxAttemptsMultiplier
  let attempts = 0

  while (placed.length < count && attempts < maxAttempts) {
    attempts += 1
    const x = (rand() - 0.5) * rangeX
    const z = (rand() - 0.5) * rangeZ
    const sample = getTerrainSample(x, z)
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
