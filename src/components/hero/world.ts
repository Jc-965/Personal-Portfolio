/**
 * Pure helpers for the hero world: cell grid sizing, scroll progress, and the camera constants shared with the
 * scene shader.
 */

/** Dark to bright. Index 0 is the empty cell. */
export const GLYPH_RAMP = ' .·:-=+*#%@'

export const clamp01 = (value: number) => Math.min(1, Math.max(0, value))

/** Hermite ease of a value clamped to 0..1, the same curve as GLSL's smoothstep(0.0, 1.0, value). */
export const smoothstep = (value: number) => {
  const t = clamp01(value)
  return t * t * (3 - 2 * t)
}

/** A grid of whole character cells centred in an area. Sizes and offsets are CSS pixels. */
export interface Grid {
  cols: number
  rows: number
  cellW: number
  cellH: number
  offsetX: number
  offsetY: number
}

export function gridFor(width: number, height: number, cellW: number, cellH: number): Grid {
  // The epsilon keeps a size that is an exact multiple of the cell from losing its last cell to rounding.
  const cols = Math.max(1, Math.floor(width / cellW + 1e-6))
  const rows = Math.max(1, Math.floor(height / cellH + 1e-6))
  return { cols, rows, cellW, cellH, offsetX: (width - cols * cellW) / 2, offsetY: (height - rows * cellH) / 2 }
}

/**
 * Progress through a pinned track, 0 to 1. `scrollY` is measured from the track's top, and 1 is where the track's
 * bottom edge meets the bottom of the viewport, which is when the next section starts to enter.
 */
export function sceneProgress(scrollY: number, trackHeight: number, viewportHeight: number): number {
  return clamp01(scrollY / Math.max(1, trackHeight - viewportHeight))
}

/** Progress of the next section's arrival, 0 to 1, over the viewport height of scroll that follows the track. */
export function arrivalProgress(scrollY: number, trackHeight: number, viewportHeight: number): number {
  return clamp01((scrollY - Math.max(0, trackHeight - viewportHeight)) / Math.max(1, viewportHeight))
}

/** The scene camera: its height at the start, its z at each end of the flight, and its focal length. */
export const CAMERA = { y: 2, startZ: -12, endZ: 14.2, focal: 1.65 } as const
/**
 * Gateway position and opening camera tilt per layout. The camera ends its flight at the gate's x and y. The
 * narrow rig centres the gate and tilts further, which raises the gate on a portrait screen.
 */
export const RIG = {
  wide: { gate: { x: 6.4, y: 3.2, z: 12 }, tilt: 0.05 },
  narrow: { gate: { x: 0, y: 5, z: 12 }, tilt: 0.26 },
} as const

export interface Projected {
  /** Fraction of the viewport width from the left. */
  x: number
  /** Fraction of the viewport height from the top. */
  y: number
  /** Distance in front of the camera along z, in world units. */
  depth: number
}

/**
 * The scene shader's camera on the CPU: projects a world point to the screen at a given scroll progress. Returns
 * null when the point is less than 0.5 in front of the camera. The unit tests use it to check where nameSlab puts
 * the lettering.
 */
export function project(point: readonly [number, number, number], progress: number, aspect: number, narrow = false): Projected | null {
  const rig = narrow ? RIG.narrow : RIG.wide
  const a = smoothstep(progress)
  const cameraX = rig.gate.x * a
  const cameraY = CAMERA.y + (rig.gate.y - CAMERA.y) * a
  const cameraZ = CAMERA.startZ + (CAMERA.endZ - CAMERA.startZ) * a
  const depth = point[2] - cameraZ
  if (depth < 0.5) return null
  const uvX = CAMERA.focal * (point[0] - cameraX) / depth
  const uvY = CAMERA.focal * (point[1] - cameraY) / depth + rig.tilt * (1 - a)
  return { x: (uvX / aspect + 1) / 2, y: (1 - uvY) / 2, depth }
}

/** The glyph shader's mapping from a brightness of 0..1 to an index into the ramp. */
export function glyphIndex(lum: number, count: number = GLYPH_RAMP.length): number {
  return Math.round(clamp01(lum) * (count - 1))
}
