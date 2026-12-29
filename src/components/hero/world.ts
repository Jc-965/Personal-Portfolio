/**
 * Pure helpers for the hero world: cell grid sizing, scroll progress, the camera constants shared with the scene
 * shader, and the pine that marks the way into the sketchbook.
 */

/** Dark to bright. Index 0 is the empty cell. */
export const GLYPH_RAMP = ' .·:-=+*#%@'

/** The font stack the glyphs and the lettering are drawn with. */
export const FONT_FAMILY = '"JetBrains Mono", "IBM Plex Mono", monospace'

/**
 * Glyph size and row height of the character grid, in CSS pixels. The narrow
 * layout's width limits the size of the lettering, so it uses a finer grid to
 * give the name enough rows to stay legible.
 */
export const CELL = { wide: { fontPx: 8, height: 10 }, narrow: { fontPx: 5.5, height: 6.5 } } as const

/** The marks of the pine that stands in the scene. They are not part of the brightness ramp. */
export const PINE_MARKS = '^/|\\'
/** Every glyph in the hero's atlas, in cell order: the ramp, then the pine's marks. */
export const ATLAS_GLYPHS = GLYPH_RAMP + PINE_MARKS
/** The pine as rows of marks, top row first. A space leaves the cell to the scene behind it. */
export const PINE_SPRITE = [' ^ ', '/|\\', '/|\\', ' | '] as const
/** Size of the pine in character cells. The scene shader centres it on the trunk, so the width is odd. */
export const PINE_SIZE = { cols: PINE_SPRITE[0].length, rows: PINE_SPRITE.length } as const
/** Atlas cell of each cell of the pine, bottom row first and left to right. A space maps to cell 0, the empty glyph. */
export const PINE_CELLS = [...PINE_SPRITE].reverse().flatMap((row) => Array.from(row, (mark) => ATLAS_GLYPHS.indexOf(mark)))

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

// Spend more of the track near the arch, where small movements in depth
// produce large changes in its apparent size. Match speed at the handoff
// even though the two sections have different lengths in CSS pixels.
export function flightProgress(travel: number, arrival: number, pinnedScreens: number): number {
  if (!arrival) return travel * (.84 - .16 * travel * travel)
  const speed = .36 / Math.max(.75, pinnedScreens)
  return .68 + arrival * (speed + (.32 - speed) * arrival)
}

// The glyph grid stays at CSS resolution. Cap only the final ink pass on
// dense displays, where a full 2x or 3x buffer can cost millions of pixels.
export function inkScale(width: number, height: number, dpr: number) {
  return Math.min(dpr, width < 768 ? 2.5 : 2, Math.sqrt(3_200_000 / (width * height)))
}

/** The scene camera: its height at the start, its z at each end of the flight, and its focal length. */
export const CAMERA = { y: 2, startZ: -12, endZ: 14.2, focal: 1.65 } as const
/** How far the pointer pans the view when it reaches an edge of the screen, in screen units. */
export const LOOK_PAN = { x: 0.0325, y: 0.0225 } as const
/**
 * Gateway position and opening camera tilt per layout. The camera ends its flight at the gate's x and y. The
 * narrow rig centres the gate and tilts further, which raises the gate on a portrait screen.
 */
export const RIG = {
  wide: { gate: { y: 3.2, z: 12 }, tilt: 0.05 },
  narrow: { gate: { y: 5, z: 12 }, tilt: 0.26 },
} as const

/** Keep the original flight line, shifting only enough to clear the name on broad screens. */
export function gateway(aspect: number, narrow: boolean) {
  const { gate } = narrow ? RIG.narrow : RIG.wide
  const scale = narrow ? Math.min(.85, aspect * 1.8) : Math.min(1, aspect * .9)
  const x = narrow ? 0 : Math.max(6.4 * scale, 6.05 * scale + .85 * aspect)
  return { ...gate, x, scale }
}

// Align with the centre of the arch before crossing. At close range, even
// a little sideways motion would throw the rim across the screen.
export function cameraAt(progress: number, gate: ReturnType<typeof gateway>, narrow: boolean) {
  // The scroll input is already eased. Keep some forward travel at the
  // start and reduce the acceleration as the rim fills the view.
  const advance = .4 * progress + .6 * smoothstep(progress)
  const z = CAMERA.startZ + (CAMERA.endZ - CAMERA.startZ) * advance
  // Ease the projected centre, compensating for perspective as depth falls.
  const offset = 1 - smoothstep((progress - .06) / .64)
  const centre = 1 - offset * (gate.z - z) / (gate.z - CAMERA.startZ)
  return {
    x: gate.x * centre,
    y: CAMERA.y + (gate.y - CAMERA.y) * centre,
    z,
    tilt: (narrow ? RIG.narrow : RIG.wide).tilt * offset,
  }
}

/**
 * Where the lettering is seen from while the scene camera is at `camera`. The name moves as if it stood at the depth
 * of the arch, so the camera's travel is scaled down by the slab's share of that depth.
 */
export function nameEye(camera: { x: number; y: number; z: number }, slabZ: number, gateZ: number): [number, number, number] {
  const share = (slabZ - CAMERA.startZ) / (gateZ - CAMERA.startZ)
  return [camera.x * share, CAMERA.y + (camera.y - CAMERA.y) * share, CAMERA.startZ + (camera.z - CAMERA.startZ) * share]
}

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
  const camera = cameraAt(progress, gateway(aspect, narrow), narrow)
  const depth = point[2] - camera.z
  if (depth < 0.5) return null
  const uvX = CAMERA.focal * (point[0] - camera.x) / depth
  const uvY = CAMERA.focal * (point[1] - camera.y) / depth + camera.tilt
  return { x: (uvX / aspect + 1) / 2, y: (1 - uvY) / 2, depth }
}

const f32 = Math.fround

/**
 * The scene shader's hash() at a lattice point. The shader works in 32-bit floats and the hash magnifies rounding,
 * so each step is rounded the same way here. Plain doubles would return unrelated values.
 */
function latticeHash(x: number, y: number): number {
  let px = f32(x * f32(123.34))
  let py = f32(y * f32(456.21))
  px = f32(px - Math.floor(px))
  py = f32(py - Math.floor(py))
  const sum = f32(f32(px * f32(px + f32(45.32))) + f32(py * f32(py + f32(45.32))))
  px = f32(px + sum)
  py = f32(py + sum)
  const product = f32(px * py)
  return product - Math.floor(product)
}

/** The scene shader's noise(): the lattice hash, blended smoothly between the four corners of a unit cell. */
function valueNoise(x: number, y: number): number {
  const ix = Math.floor(x)
  const iy = Math.floor(y)
  const tx = smoothstep(x - ix)
  const ty = smoothstep(y - iy)
  const near = latticeHash(ix, iy) + (latticeHash(ix + 1, iy) - latticeHash(ix, iy)) * tx
  const far = latticeHash(ix, iy + 1) + (latticeHash(ix + 1, iy + 1) - latticeHash(ix, iy + 1)) * tx
  return near + (far - near) * ty
}

/**
 * Height of the ground at a world x and z. It mirrors terrain() in the scene shader: a flat valley floor along
 * x = 4 that rises into rolling hills on either side.
 */
export function groundHeight(x: number, z: number): number {
  const dx = (x - 4) * 0.13
  const corridor = 1 - Math.exp(-dx * dx)
  const hills = Math.sin(x * 0.22) * Math.cos(z * 0.13) * 2.6
  return -2.3 + corridor * (hills + valueNoise(f32(f32(x) * f32(0.18)), f32(f32(z) * f32(0.18))) * 2)
}

/** The narrow rig's pine stands on the rise to the left of the arch, level with it. */
const PINE_NARROW = { x: -4.5, z: 12 } as const
/**
 * The wide rig's pine stands on the lower slope of the hill to the right of the arch. `z` is its depth. `gap` is how
 * far across the space between the arch and the screen's right edge it sits on the opening screen, and `limit`
 * keeps it on the slope on very wide screens. Both are in screen units.
 */
const PINE_WIDE = { z: 13, gap: 0.3, limit: 1.3 } as const
/** Radius that covers the arch's rim and the dial around it at the start of the flight, in gate units. */
const ARCH_REACH = 6.5

/**
 * World position of the pine's foot on the ground, as [x, y, z]. The wide rig moves it sideways with the aspect
 * ratio, because the arch moves too and a narrower window leaves less room beside it.
 */
export function pineSpot(aspect: number, narrow: boolean): [number, number, number] {
  if (narrow) return [PINE_NARROW.x, groundHeight(PINE_NARROW.x, PINE_NARROW.z), PINE_NARROW.z]
  const gate = gateway(aspect, false)
  // Right edge of the arch on the opening screen, in the same units as the screen's half-width, which is `aspect`.
  const rim = CAMERA.focal * (gate.x + ARCH_REACH * gate.scale) / (gate.z - CAMERA.startZ)
  const screenX = Math.min(PINE_WIDE.limit, rim + PINE_WIDE.gap * (aspect - rim))
  const x = screenX * (PINE_WIDE.z - CAMERA.startZ) / CAMERA.focal
  return [x, groundHeight(x, PINE_WIDE.z), PINE_WIDE.z]
}

/**
 * The grid cell under the pine's foot, found the way the scene shader finds it: the foot is projected through the
 * camera with its tilt and the pointer's pan, then snapped to a cell. `col` counts from the left and `row` from the
 * bottom, and either can be outside the grid. Returns null when the foot is less than 0.5 in front of the camera.
 */
export function pineCell(
  spot: readonly [number, number, number],
  camera: ReturnType<typeof cameraAt>,
  lookX: number,
  lookY: number,
  grid: Grid,
): { col: number; row: number } | null {
  const ahead = spot[2] - camera.z
  if (ahead <= 0.5) return null
  const aspect = (grid.cols * grid.cellW) / (grid.rows * grid.cellH)
  const u = CAMERA.focal * (spot[0] - camera.x) / ahead - lookX * LOOK_PAN.x
  const v = CAMERA.focal * (spot[1] - camera.y) / ahead - lookY * LOOK_PAN.y + camera.tilt
  return { col: Math.floor((u / aspect + 1) / 2 * grid.cols), row: Math.floor((v + 1) / 2 * grid.rows) }
}

/** The glyph shader's mapping from a brightness of 0..1 to an index into the ramp. */
export function glyphIndex(lum: number, count: number = GLYPH_RAMP.length): number {
  return Math.round(clamp01(lum) * (count - 1))
}
