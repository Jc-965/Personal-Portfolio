// Scalar maths and noise shared by the terrain generators. This module has no imports, so the worker and the
// main thread can both load it without pulling in the rest of the scene.

export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

export function saturate(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

export function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = saturate((value - edge0) / (edge1 - edge0))
  return t * t * (3 - 2 * t)
}

/** Maps noise from roughly [-1, 1] to [0, 1]. */
export function remapNoise(value: number): number {
  return value * 0.5 + 0.5
}

/** The smaller of two values, with the crease rounded over a width of `k`. */
export function smoothMin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k
  return Math.min(a, b) - h * h * k * 0.25
}

export function smoothMax(a: number, b: number, k: number): number {
  return -smoothMin(-a, -b, k)
}

/** Wraps an angle in radians to (-PI, PI]. */
export function wrapAngle(angle: number): number {
  return angle - Math.PI * 2 * Math.round(angle / (Math.PI * 2))
}

function mod289(x: number): number {
  return x - Math.floor(x * (1.0 / 289.0)) * 289.0
}

function permute(x: number): number {
  return mod289(((x * 34.0) + 1.0) * x)
}

function fade(t: number): number {
  return t * t * t * (t * (t * 6.0 - 15.0) + 10.0)
}

function dot2(ax: number, ay: number, bx: number, by: number): number {
  return ax * bx + ay * by
}

/**
 * Classic 2D Perlin noise, roughly in [-1, 1]. A scalar port of the GLSL `cnoise`, so code that needs the same
 * pattern on the CPU and the GPU can use it on both sides.
 */
export function cnoise(px: number, py: number): number {
  const pix = Math.floor(px)
  const piy = Math.floor(py)
  const pfx = px - pix
  const pfy = py - piy

  const ix0 = mod289(pix)
  const ix1 = mod289(pix + 1)
  const iy0 = mod289(piy)
  const iy1 = mod289(piy + 1)

  const i00 = permute(permute(ix0) + iy0)
  const i10 = permute(permute(ix1) + iy0)
  const i01 = permute(permute(ix0) + iy1)
  const i11 = permute(permute(ix1) + iy1)

  const gx = (n: number) => (n * (1.0 / 41.0)) % 1.0 * 2.0 - 1.0
  const gy = (n: number) => Math.abs(gx(n)) - 0.5
  const tx = (n: number) => Math.floor(gx(n) + 0.5)

  const gx00 = gx(i00) - tx(i00)
  const gy00 = gy(i00)
  const gx10 = gx(i10) - tx(i10)
  const gy10 = gy(i10)
  const gx01 = gx(i01) - tx(i01)
  const gy01 = gy(i01)
  const gx11 = gx(i11) - tx(i11)
  const gy11 = gy(i11)

  const norm = (gxi: number, gyi: number) => {
    const d = gxi * gxi + gyi * gyi
    return 1.79284291400159 - 0.85373472095314 * d
  }

  const n00g = norm(gx00, gy00)
  const n10g = norm(gx10, gy10)
  const n01g = norm(gx01, gy01)
  const n11g = norm(gx11, gy11)

  const n00 = dot2(gx00 * n00g, gy00 * n00g, pfx, pfy)
  const n10 = dot2(gx10 * n10g, gy10 * n10g, pfx - 1, pfy)
  const n01 = dot2(gx01 * n01g, gy01 * n01g, pfx, pfy - 1)
  const n11 = dot2(gx11 * n11g, gy11 * n11g, pfx - 1, pfy - 1)

  const fx = fade(pfx)
  const fy = fade(pfy)
  const nx0 = lerp(n00, n10, fx)
  const nx1 = lerp(n01, n11, fx)
  return 2.3 * lerp(nx0, nx1, fy)
}

// 256 unit gradients around the circle, indexed by the low byte of the lattice hash.
const GRADIENT_X = new Float32Array(256)
const GRADIENT_Y = new Float32Array(256)
for (let i = 0; i < 256; i++) {
  GRADIENT_X[i] = Math.cos(i * Math.PI / 128)
  GRADIENT_Y[i] = Math.sin(i * Math.PI / 128)
}

function latticeHash(x: number, y: number): number {
  const h = Math.imul(x ^ y ^ (x ^ y) >>> 15, 0x2c1b3c6d)
  return (h ^ h >>> 13) & 255
}

/**
 * 2D gradient noise with an integer lattice hash, roughly in [-1, 1] and zero on the lattice. The terrain
 * generators call it about fifteen times per vertex, and it runs several times faster than `cnoise`.
 */
export function noise2(x: number, y: number): number {
  const ix = Math.floor(x)
  const iy = Math.floor(y)
  const fx = x - ix
  const fy = y - iy
  const x0 = Math.imul(ix, 0x27d4eb2d)
  const x1 = Math.imul(ix + 1, 0x27d4eb2d)
  const y0 = Math.imul(iy, 0x165667b1)
  const y1 = Math.imul(iy + 1, 0x165667b1)
  const h00 = latticeHash(x0, y0)
  const h10 = latticeHash(x1, y0)
  const h01 = latticeHash(x0, y1)
  const h11 = latticeHash(x1, y1)
  const n00 = GRADIENT_X[h00] * fx + GRADIENT_Y[h00] * fy
  const n10 = GRADIENT_X[h10] * (fx - 1) + GRADIENT_Y[h10] * fy
  const n01 = GRADIENT_X[h01] * fx + GRADIENT_Y[h01] * (fy - 1)
  const n11 = GRADIENT_X[h11] * (fx - 1) + GRADIENT_Y[h11] * (fy - 1)
  const u = fade(fx)
  const top = n00 + (n10 - n00) * u
  return 1.55 * (top + (n01 + (n11 - n01) * u - top) * fade(fy))
}

/** Deterministic random numbers in [0, 1) from the mulberry32 generator. */
export function mulberry32(seed: number) {
  let state = seed | 0
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
