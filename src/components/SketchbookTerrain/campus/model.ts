// Tools for building the campus as merged triangles: a sheet that collects faces with their colours and window
// patterns, and the few solid shapes that buildings are made of. A ring is a list of x, z pairs that turns from +x
// toward +z, which is how plan.ts stores every footprint.
import * as THREE from 'three'
import { PANE } from './material.ts'
import { insideRing, signedArea, type Outline } from './plan.ts'

export type Point = readonly [number, number, number]
/** A colour as linear red, green, and blue. */
export type Tone = readonly [number, number, number]

const tones = new Map<string, Tone>()
/** The linear colour of an sRGB hex string, optionally scaled in brightness. */
export function tone(hex: string, gain = 1): Tone {
  let found = tones.get(hex)
  if (!found) {
    const colour = new THREE.Color(hex)
    tones.set(hex, found = [colour.r, colour.g, colour.b])
  }
  return gain === 1 ? found : [found[0] * gain, found[1] * gain, found[2] * gain]
}

/** The height of a face above the base of its building that marks it as no wall: it takes no window rows. */
const NO_STOREY = 99

/** Triangles under construction, with the attributes that campusMaterial reads. */
export class Sheet {
  position: number[] = []
  tone: number[] = []
  pane: number[] = []

  // Normals come from screen derivatives. Even a sharp corner can share one vertex across
  // adjacent faces when the colour and pattern coordinates match.
  indices: number[] = []

  corner(p: Point, colour: Tone, u = 0, v = NO_STOREY, kind = 0) {
    this.position.push(p[0], p[1], p[2])
    this.tone.push(colour[0], colour[1], colour[2])
    this.pane.push(u, v, kind)
    return this.position.length / 3 - 1
  }

  face(a: number, b: number, c: number, d: number) {
    this.indices.push(a, b, c, a, c, d)
  }

  tri(a: Point, b: Point, c: Point, colour: Tone) {
    this.indices.push(this.corner(a, colour), this.corner(b, colour), this.corner(c, colour))
  }

  /**
   * A four-sided face. `kind` is a pattern of PANE. The pattern runs from u0 at a and d to u1 at b and c, and from
   * v0 at a and b to v1 at c and d.
   */
  quad(a: Point, b: Point, c: Point, d: Point, colour: Tone, kind = 0, u0 = 0, u1 = 0, v0 = NO_STOREY, v1 = NO_STOREY) {
    this.face(this.corner(a, colour, u0, v0, kind), this.corner(b, colour, u1, v0, kind),
      this.corner(c, colour, u1, v1, kind), this.corner(d, colour, u0, v1, kind))
  }

  get triangles() { return this.indices.length / 3 }

  /** The finished geometry. `sunAt` gives the baked sunlight that reaches a vertex, from 0 to 1. */
  build(sunAt: (x: number, y: number, z: number) => number) {
    const geometry = new THREE.BufferGeometry()
    const count = this.position.length / 3
    const lit = new Float32Array(count)
    for (let i = 0; i < count; i++) lit[i] = sunAt(this.position[i * 3], this.position[i * 3 + 1], this.position[i * 3 + 2])
    geometry.setIndex(this.indices)
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3))
    geometry.setAttribute('tone', new THREE.Float32BufferAttribute(this.tone, 3))
    geometry.setAttribute('pane', new THREE.Float32BufferAttribute(this.pane, 3))
    geometry.setAttribute('lit', new THREE.BufferAttribute(lit, 1))
    geometry.computeBoundingSphere()
    return geometry
  }
}

/** A height for every corner of a ring: one number for a level edge, or a function of the corner. */
export type Level = number | ((x: number, z: number) => number)
const at = (level: Level, x: number, z: number) => (typeof level === 'number' ? level : level(x, z))

export interface WallStyle {
  colour: Tone
  /** The window pattern, the width of one bay, and the height of one storey. */
  kind: number
  bay: number
  storey: number
  /** The height that storeys are counted from. */
  datum: Level
}

/** Walls around a ring from `foot` up to `eave`. A long wall is cut into lengths of about five units. */
export function walls(sheet: Sheet, ring: Outline, foot: Level, eave: Level, style: WallStyle) {
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const x0 = ring[j], z0 = ring[j + 1], x1 = ring[i], z1 = ring[i + 1]
    const length = Math.hypot(x1 - x0, z1 - z0)
    if (length < .02) continue
    // A wall shorter than half a bay has no window.
    const bays = length < style.bay * .55 ? 0 : Math.max(1, Math.round(length / style.bay))
    const parts = Math.max(1, Math.ceil(length / 5))
    for (let k = 0; k < parts; k++) {
      const ta = k / parts, tb = (k + 1) / parts
      const ax = x0 + (x1 - x0) * ta, az = z0 + (z1 - z0) * ta, bx = x0 + (x1 - x0) * tb, bz = z0 + (z1 - z0) * tb
      const da = at(style.datum, ax, az), db = at(style.datum, bx, bz)
      const fa = at(foot, ax, az), fb = at(foot, bx, bz), ea = at(eave, ax, az), eb = at(eave, bx, bz)
      const kind = bays ? style.kind : 0
      // The two ends can stand on different ground, so each corner carries its own height in storeys.
      const ua = bays * ta, ub = bays * tb
      sheet.face(
        sheet.corner([ax, fa, az], style.colour, ua, (fa - da) / style.storey, kind),
        sheet.corner([bx, fb, bz], style.colour, ub, (fb - db) / style.storey, kind),
        sheet.corner([bx, eb, bz], style.colour, ub, (eb - db) / style.storey, kind),
        sheet.corner([ax, ea, az], style.colour, ua, (ea - da) / style.storey, kind),
      )
    }
  }
}

const vectors = (ring: Outline) => {
  const points: THREE.Vector2[] = []
  for (let i = 0; i < ring.length; i += 2) points.push(new THREE.Vector2(ring[i], ring[i + 1]))
  return points
}

/** A flat or tilted cover over a ring with holes, at the height that `level` gives each corner. */
export function cover(sheet: Sheet, rings: Outline[], level: Level, colour: Tone) {
  const all = rings.flat()
  const faces = THREE.ShapeUtils.triangulateShape(vectors(rings[0]), rings.slice(1).map(vectors))
  const point = (index: number): Point => [all[index * 2], at(level, all[index * 2], all[index * 2 + 1]), all[index * 2 + 1]]
  for (const [a, b, c] of faces) sheet.tri(point(a), point(b), point(c), colour)
}

function crosses(ring: Outline) {
  const count = ring.length / 2
  for (let i = 0; i < count; i++) {
    const ax = ring[i * 2], az = ring[i * 2 + 1], bx = ring[(i + 1) % count * 2], bz = ring[(i + 1) % count * 2 + 1]
    for (let j = i + 2; j < count; j++) {
      if ((j + 1) % count === i) continue
      const cx = ring[j * 2], cz = ring[j * 2 + 1], dx = ring[(j + 1) % count * 2], dz = ring[(j + 1) % count * 2 + 1]
      const d1 = (bx - ax) * (cz - az) - (bz - az) * (cx - ax), d2 = (bx - ax) * (dz - az) - (bz - az) * (dx - ax)
      const d3 = (dx - cx) * (az - cz) - (dz - cz) * (ax - cx), d4 = (dx - cx) * (bz - cz) - (dz - cz) * (bx - cx)
      if (d1 * d2 < 0 && d3 * d4 < 0) return true
    }
  }
  return false
}

/**
 * The ring moved inward by `distance`, corner for corner, or outward for a negative distance. Returns undefined
 * when the result folds over itself or leaves the ring, which happens when a wing is narrower than twice the
 * distance.
 */
export function inset(ring: Outline, distance: number): Outline | undefined {
  const count = ring.length / 2
  const out: Outline = []
  for (let i = 0; i < count; i++) {
    const px = ring[(i + count - 1) % count * 2], pz = ring[(i + count - 1) % count * 2 + 1]
    const x = ring[i * 2], z = ring[i * 2 + 1]
    const nx = ring[(i + 1) % count * 2], nz = ring[(i + 1) % count * 2 + 1]
    const a = Math.hypot(x - px, z - pz) || 1, b = Math.hypot(nx - x, nz - z) || 1
    // The inward normals of the two edges that meet at the corner. Their sum, scaled, is the mitre.
    const ax = -(z - pz) / a, az = (x - px) / a, bx = -(nz - z) / b, bz = (nx - x) / b
    const scale = distance / Math.max(.34, 1 + ax * bx + az * bz)
    out.push(x + (ax + bx) * scale, z + (az + bz) * scale)
  }
  if (signedArea(out) <= 0 || crosses(out)) return undefined
  if (distance > 0) for (let i = 0; i < out.length; i += 2) if (!insideRing(ring, out[i], out[i + 1])) return undefined
  return out
}

/** About half the width of a ring's wings: its area over its perimeter. */
export function halfWidth(ring: Outline) {
  let perimeter = 0
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) perimeter += Math.hypot(ring[i] - ring[j], ring[i + 1] - ring[j + 1])
  return signedArea(ring) / 2 / perimeter
}

/**
 * A hipped roof over a footprint: slopes that rise `rise` over an inset of `distance` from the outer wall and from
 * the wall of every courtyard, closed by a deck on top. Tries a shallower inset when the full one does not fit.
 * Returns false when no inset fits, and the caller roofs the footprint flat.
 */
export function hipRoof(sheet: Sheet, rings: Outline[], eave: Level, distance: number, rise: number, slope: Tone, deck: Tone) {
  for (const share of [1, .6, .35, .18]) {
    // The outer wall moves inward. A courtyard wall moves outward from the courtyard, which is into the roof.
    const tops = rings.map((ring, k) => inset(ring, k ? -distance * share : distance * share))
    if (tops.some((top, k) => !top || (k > 0 && !insideRing(tops[0]!, top[0], top[1])))) continue
    const lift = rise * share
    // The deck takes the height of the eave under each of its corners, so it follows a roof that steps downhill.
    const eaveOf = new Map<string, number>()
    rings.forEach((ring, k) => {
      const top = tops[k]!
      for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
        const ya = at(eave, ring[j], ring[j + 1]), yb = at(eave, ring[i], ring[i + 1])
        sheet.quad([ring[j], ya, ring[j + 1]], [ring[i], yb, ring[i + 1]], [top[i], yb + lift, top[i + 1]], [top[j], ya + lift, top[j + 1]],
          // Alternate faces differ a little in tone, which keeps the hips visible in flat light.
          (i / 2) % 2 ? slope : [slope[0] * .93, slope[1] * .93, slope[2] * .93],
          PANE.metal, 0, Math.hypot(ring[i] - ring[j], ring[i + 1] - ring[j + 1]) / .35, 0, 1)
        eaveOf.set(top[i] + ',' + top[i + 1], yb)
      }
    })
    cover(sheet, tops as Outline[], (x, z) => (eaveOf.get(x + ',' + z) ?? at(eave, x, z)) + lift, deck)
    return true
  }
  return false
}

// The six faces of a block from its eight corners. Corner i is on the far side of the first axis when bit 0 is
// set, of the second when bit 1 is set, and of the third when bit 2 is set.
const BLOCK_FACES = [[0, 1, 3, 2], [4, 5, 7, 6], [0, 1, 5, 4], [2, 3, 7, 6], [0, 2, 6, 4], [1, 3, 7, 5]]
function block(sheet: Sheet, corners: Point[], colour: Tone, kind: number) {
  const first = sheet.position.length / 3
  if (!kind) for (const p of corners) sheet.corner(p, colour)
  for (const [a, b, c, d] of BLOCK_FACES) {
    if (kind) sheet.quad(corners[a], corners[b], corners[c], corners[d], colour, kind, 0, 1, 0, 1)
    else sheet.face(first + a, first + b, first + c, first + d)
  }
}

/** A box with its base centred at (x, y, z), turned by `yaw` around the vertical. */
export function box(sheet: Sheet, x: number, y: number, z: number, wide: number, tall: number, deep: number, yaw: number, colour: Tone, kind = 0) {
  const cos = Math.cos(yaw), sin = Math.sin(yaw)
  const corners: Point[] = []
  for (let i = 0; i < 8; i++) {
    const across = (i & 1 ? .5 : -.5) * wide, along = (i & 4 ? .5 : -.5) * deep
    corners.push([x + across * cos + along * sin, y + (i & 2 ? tall : 0), z - across * sin + along * cos])
  }
  block(sheet, corners, colour, kind)
}

/** An upright cylinder or cone frustum with its base at (x, y, z). With `capped`, both ends are closed. */
export function drum(sheet: Sheet, x: number, y: number, z: number, bottom: number, top: number, tall: number, sides: number, colour: Tone, capped = true) {
  const first = sheet.position.length / 3
  for (let k = 0; k < sides; k++) {
    const a = k * Math.PI * 2 / sides, dx = Math.cos(a), dz = Math.sin(a)
    sheet.corner([x + dx * bottom, y, z + dz * bottom], colour)
    sheet.corner([x + dx * top, y + tall, z + dz * top], colour)
    const i = first + k * 2, j = first + (k + 1) % sides * 2
    sheet.face(i, j, j + 1, i + 1)
    if (capped && k > 0 && k < sides - 1) {
      sheet.indices.push(first, j, i)
      if (top > 0) sheet.indices.push(first + 1, i + 1, j + 1)
    }
  }
}

/** A straight bar between two points, square in section. */
export function bar(sheet: Sheet, from: Point, to: Point, thick: number, colour: Tone, kind = 0) {
  const dx = to[0] - from[0], dy = to[1] - from[1], dz = to[2] - from[2]
  const length = Math.hypot(dx, dy, dz) || 1
  // Two directions square to the bar and to each other. An upright bar has no level direction of its own.
  const flat = Math.hypot(dx, dz)
  const ux = flat > 1e-6 ? -dz / flat : 1, uz = flat > 1e-6 ? dx / flat : 0
  const vx = (dy * uz) / length, vy = (dz * ux - dx * uz) / length, vz = (-dy * ux) / length
  const half = thick / 2
  const corners: Point[] = []
  for (let i = 0; i < 8; i++) {
    const end = i & 2 ? to : from, a = i & 1 ? half : -half, b = i & 4 ? half : -half
    corners.push([end[0] + ux * a + vx * b, end[1] + vy * b, end[2] + uz * a + vz * b])
  }
  block(sheet, corners, colour, kind)
}
