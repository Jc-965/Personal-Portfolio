// The sculpted layer on top of the procedural terrain: a square grid of height offsets that covers the whole
// terrain mesh. This module holds the grid maths. useTerrainDeformation.ts owns the buffers and the texture.
//
// Grid values are in deformation units. Column px runs along world +x and row py runs along world -z, which matches
// the uv layout of the terrain plane, so the grid uploads to the vertex shader as a texture without a flip.
import { MathUtils } from 'three'
import { TERRAIN_HALF_SIZE, TERRAIN_WORLD_SIZE, clamp, cnoise, getTerrainHeight } from './terrainField.ts'
import { MAX_PITCH } from '../ridgeProfile.ts'

/** Cells along each side of the grid. One cell covers one cell of the terrain mesh. */
export const DEFORM_SIZE = 144
/** World units per step of the brush radius that the controls set. A radius of 10 reaches 11.25 units. */
export const BRUSH_UNIT = 1.125
/** The brush radius of the controls, in grid cells. */
export const brushCells = (radius: number) => radius * BRUSH_UNIT * DEFORM_SIZE / TERRAIN_WORLD_SIZE
/** World units of height per deformation unit. Also the value of the shader's uDeformStrength. */
export const DEFORM_WORLD_STRENGTH = 5.0
/** Fraction of each value that a 60 Hz frame removes at full decay. */
const MAX_DECAY_STEP = 0.01

export type BrushMode = 'raise' | 'lower' | 'flatten' | 'smooth' | 'noise' | 'restore'

/** The order the brush button cycles through. */
export const BRUSH_MODES: BrushMode[] = ['raise', 'lower', 'flatten', 'smooth', 'noise']

// Radius is in grid cells of one and a half world units each. For raise and lower, strength is the offset added
// at the brush centre per application. For the other modes it scales how far a cell blends toward its target.
const BRUSH_CONFIGS: Record<BrushMode, { radius: number; strength: number }> = {
  raise: { radius: 9, strength: 0.06 },
  lower: { radius: 9, strength: -0.06 },
  flatten: { radius: 12, strength: 0.42 },
  smooth: { radius: 14, strength: 0.16 },
  noise: { radius: 12, strength: 0.18 },
  restore: { radius: 6, strength: 0.7 },
}

const cellWorldX = (px: number) => ((px + 0.5) / DEFORM_SIZE) * TERRAIN_WORLD_SIZE - TERRAIN_HALF_SIZE
const cellWorldZ = (py: number) => TERRAIN_HALF_SIZE - ((py + 0.5) / DEFORM_SIZE) * TERRAIN_WORLD_SIZE

export function createDeformationGrid() {
  return new Float32Array(DEFORM_SIZE * DEFORM_SIZE)
}

/** The undeformed terrain height at the centre of every grid cell. The flatten brush levels against it. */
export function createBaseHeights(heightAt: (x: number, z: number) => number = getTerrainHeight) {
  const heights = createDeformationGrid()
  for (let py = 0; py < DEFORM_SIZE; py++) {
    for (let px = 0; px < DEFORM_SIZE; px++) {
      heights[py * DEFORM_SIZE + px] = heightAt(cellWorldX(px), cellWorldZ(py))
    }
  }
  return heights
}

function averageAround(source: Float32Array, px: number, py: number, kernel: number) {
  let sum = 0
  let count = 0
  for (let sy = -kernel; sy <= kernel; sy++) {
    for (let sx = -kernel; sx <= kernel; sx++) {
      const nx = px + sx
      const ny = py + sy
      if (nx < 0 || nx >= DEFORM_SIZE || ny < 0 || ny >= DEFORM_SIZE) continue
      sum += source[ny * DEFORM_SIZE + nx]
      count++
    }
  }
  return sum / count
}

// The roughen brush raises ridges, swirled bands, and terraces that the procedural terrain never produces.
// localX and localY are the offset from the brush centre in brush radii. Returns an uplift of 0 to 1.6.
function roughPattern(px: number, py: number, localX: number, localY: number, radiusNorm: number) {
  const angle = Math.atan2(localY, localX)
  const worldX = cellWorldX(px)
  const worldZ = cellWorldZ(py)

  const warpBase = cnoise(worldX * 0.1 + 13.7, worldZ * 0.1 - 8.2)
  const warpedNoise = cnoise(
    worldX * 0.34 + warpBase * 3.1 + localY * 1.8,
    worldZ * 0.34 - warpBase * 3.1 - localX * 1.8,
  )
  const warpedNoise01 = warpedNoise * 0.5 + 0.5
  const ridges = 1 - Math.abs(Math.sin(localX * 5.4 - localY * 3.8 + warpBase * 4.2))
  const swirlBands = 1 - Math.abs(Math.sin(angle * 3.0 + radiusNorm * 10.5 + warpBase * 4.8))
  const terraces = Math.round((warpedNoise01 + swirlBands * 0.45) * 4.2) / 4.2
  const crown = Math.pow(1 - radiusNorm, 0.72)
  const uplift = (
    ridges * 0.34 +
    warpedNoise01 * 0.2 +
    swirlBands * 0.22 +
    terraces * 0.24
  ) * (0.58 + crown * 0.42)

  return clamp(uplift, 0, 1.6)
}

/**
 * Applies one brush stamp centred on (u, v), the uv coordinates of the terrain plane. `scratch` receives a copy of
 * the grid before the stamp, so every cell reads its neighbours as they were.
 */
export function applyBrush(
  data: Float32Array,
  scratch: Float32Array,
  baseHeights: Float32Array,
  u: number,
  v: number,
  mode: BrushMode,
  strengthMul: number,
  radius = BRUSH_CONFIGS[mode].radius,
  lawn?: Float32Array,
) {
  const cfg = BRUSH_CONFIGS[mode]
  // The radius can fall between two cells, so the loop covers the next whole cell.
  const span = Math.ceil(radius)
  const effectiveStrength = cfg.strength * strengthMul
  const source = scratch
  source.set(data)

  // A small campus brush tracks the exact pointer between cell centres.
  const x = lawn ? u * DEFORM_SIZE - .5 : Math.floor(u * (DEFORM_SIZE - 1))
  const y = lawn ? v * DEFORM_SIZE - .5 : Math.floor(v * (DEFORM_SIZE - 1))
  const cx = clamp(Math.round(x), 0, DEFORM_SIZE - 1)
  const cy = clamp(Math.round(y), 0, DEFORM_SIZE - 1)
  let changed = false
  const centerIdx = cy * DEFORM_SIZE + cx
  const centerWorldHeight = baseHeights[centerIdx] + source[centerIdx] * DEFORM_WORLD_STRENGTH

  for (let dy = -span; dy <= span; dy++) {
    for (let dx = -span; dx <= span; dx++) {
      const px = cx + dx
      const py = cy + dy
      if (px < 0 || px >= DEFORM_SIZE || py < 0 || py >= DEFORM_SIZE) continue

      const idx = py * DEFORM_SIZE + px
      if (lawn && !lawn[idx]) continue
      const dist = Math.hypot(px - x, py - y)
      if (dist > radius) continue

      // Smoothstep falloff: 1 at the brush centre, 0 at the rim, flat at both ends.
      const radiusNorm = dist / radius
      const falloff = 1.0 - dist / radius
      const weight = falloff * falloff * (3.0 - 2.0 * falloff)

      switch (mode) {
        case 'restore':
          data[idx] = source[idx] * Math.max(0, 1 - effectiveStrength * weight)
          if (Math.abs(data[idx]) < .001) data[idx] = 0
          break
        case 'raise':
        case 'lower':
          data[idx] = source[idx] + effectiveStrength * weight * (lawn ? .36 : 1)
          break
        case 'flatten': {
          // Pull the deformed surface toward the world height under the brush centre.
          const targetDeform = (centerWorldHeight - baseHeights[idx]) / DEFORM_WORLD_STRENGTH
          const blend = clamp(weight * Math.abs(effectiveStrength) * 5.4, 0, 1)
          data[idx] = MathUtils.lerp(source[idx], targetDeform, blend)
          break
        }
        case 'smooth': {
          const targetDeform = lawn ? averageAround(source, px, py, 1)
            : MathUtils.lerp(averageAround(source, px, py, 3), averageAround(source, px, py, 6), .22)
          const blend = clamp(weight * (0.08 + Math.abs(effectiveStrength) * 2.15), 0, 1)
          data[idx] = MathUtils.lerp(source[idx], targetDeform, blend)
          break
        }
        case 'noise': {
          const localAverageDeform = averageAround(source, px, py, 3)
          const pattern = roughPattern(px, py, (px - cx) / radius, (py - cy) / radius, radiusNorm)
          const upliftBase = Math.max(source[idx], localAverageDeform)
          const amplitude = (0.18 + Math.abs(effectiveStrength) * 6.4) * MathUtils.lerp(0.4, 1, weight)
          const targetDeform = clamp(
            upliftBase + pattern * amplitude,
            -8,
            8,
          )
          const blend = clamp(weight * (0.08 + Math.abs(effectiveStrength) * 2.8), 0, 1)
          data[idx] = MathUtils.lerp(source[idx], targetDeform, blend)
          break
        }
      }
      if (lawn) {
        // Keep the grade low and taper to the original elevation at every verge.
        const limit = 1.65 * lawn[idx]
        data[idx] = clamp(data[idx], -Math.min(limit, Math.max(0, baseHeights[idx] - .12)) / DEFORM_WORLD_STRENGTH,
          limit / DEFORM_WORLD_STRENGTH)
      }
      if (data[idx] !== source[idx]) changed = true
    }
  }
  return changed
}

/**
 * Shrinks every value toward zero by one frame's worth of decay and zeroes values too small to see. `amount` is
 * the decay slider, 0 to 1. Returns whether any deformation is left.
 */
export function decayDeformation(data: Float32Array, amount: number, seconds = 1 / 60) {
  const decayRate = (1 - amount * MAX_DECAY_STEP) ** (seconds * 60)
  let hasValues = false
  for (let i = 0; i < data.length; i++) {
    if (Math.abs(data[i]) > 0.001) {
      data[i] *= decayRate
      hasValues = true
    } else {
      data[i] = 0
    }
  }
  return hasValues
}

/** The sculpted height offset at a world position, in world units. Zero outside the terrain. */
export function sampleDeformation(data: Float32Array, worldX: number, worldZ: number) {
  const u = (worldX + TERRAIN_HALF_SIZE) / TERRAIN_WORLD_SIZE
  const v = (-worldZ + TERRAIN_HALF_SIZE) / TERRAIN_WORLD_SIZE
  if (u < 0 || u > 1 || v < 0 || v > 1) return 0
  const x = clamp(u * DEFORM_SIZE - .5, 0, DEFORM_SIZE - 1)
  const y = clamp(v * DEFORM_SIZE - .5, 0, DEFORM_SIZE - 1)
  const i = Math.min(Math.floor(x), DEFORM_SIZE - 2)
  const j = Math.min(Math.floor(y), DEFORM_SIZE - 2)
  const a = j * DEFORM_SIZE + i
  const b = a + DEFORM_SIZE
  return MathUtils.lerp(
    MathUtils.lerp(data[a], data[a + 1], x - i),
    MathUtils.lerp(data[b], data[b + 1], x - i), y - j,
  ) * DEFORM_WORLD_STRENGTH
}

// The summits share the same 70-unit span whatever the length of the melody.
// Blend the shoulders back into the untouched landscape on all four sides.
export const RIDGE_Z = -27
export const summitX = (notes: number[]) => notes.indexOf(Math.max(...notes)) * 70 / (notes.length - 1) - 35
/** Height of the walkable ridge at a pitch, in world units. The scale spans 13.3 units above the lowest pitch. */
export const summitY = (pitch: number) => 9 + pitch * 13.3 / MAX_PITCH
export function ridgeOffset(notes: number[], x: number, z: number, ground: number) {
  const along = MathUtils.smoothstep(47 - Math.abs(x), 0, 12)
  const across = MathUtils.smoothstep(15 - Math.abs(z - RIDGE_Z), 0, 15)
  if (!along || !across) return 0
  const k = clamp((x + 35) / 70, 0, 1) * (notes.length - 1)
  const i = Math.min(notes.length - 2, Math.floor(k))
  const pitch = MathUtils.lerp(notes[i], notes[i + 1], k - i)
  return (summitY(pitch) - ground) * along * across / DEFORM_WORLD_STRENGTH
}
