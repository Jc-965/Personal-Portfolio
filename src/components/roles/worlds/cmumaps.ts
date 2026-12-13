/**
 * The CMUMaps world: Carnegie Mellon's campus as a cut-paper model on a green cutting mat, built from the CMUMaps
 * pipeline's own output (public/roles/cmumaps/campus.json). A cream base sheet carries the streets as strips of grey
 * card and the lawns as green card. Every building is a stack of card layers on its real footprint, one layer per
 * floor, and a red map pin marks each entrance. A craft knife, a steel ruler, a pencil, a title card, and the offcut
 * some of the footprints were cut from lie on the mat.
 *
 * In a row the finished model rests on its mat. On the journey page the arrival shows it whole. As the work act
 * begins the pins lift out and the layers lift off until the base sheet is bare, and then the scroll replays the
 * pipeline: the OpenStreetMap nodes appear as ink dots at the footprint corners, a pencil line traces each footprint
 * and writes its floor count inside, the floors stack up one card at a time, and the entrance pins drop in. Each
 * step crosses the campus as a wave. The last act flies low over the central quad of the finished model. Pointing at
 * a building tints it and names it.
 *
 * All the building layers are one mesh. A layer is a run of its vertices, and the update moves a run when that
 * layer's place on the scroll changes, so the stacking needs no shader of its own and the shadow pass follows it.
 */
import * as THREE from 'three'
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { easeOut, glide, mulberry32, ramp, seat, smooth } from '../worldkit/math'
import { FONT } from '../worldkit/text'
import type { Shot } from '../worldkit/rig'
import { createWorld } from '../worldkit/world'
import type { IslandFactory, IslandPanel } from '../types'

interface Building { code: string; name: string; floors: number; rings: [number, number][][]; entrances: [number, number][] }
/** campus.json: positions are metres east and north of the campus centre. Street ranks run 1 (local) to 3 (arterial). */
interface Campus { buildings: Building[]; streets: { rank: number; line: [number, number][] }[]; green: [number, number][][] }
type RGB = readonly [number, number, number]

/** World units per metre, and the middle of the data in its own metres. One world unit is 10 cm of the mat. */
const METRE = 0.0027
const DATA = { x: -48, y: 80 }
/** The mat: its size, thickness, and corner radius, with its top at y 0. Its printed grid is 45 by 30 cells. */
const MAT = { w: 4.96, d: 3.46, t: 0.1, r: 0.15 }
const FIELD = { w: 4.5, d: 3, cell: 0.1 }
/** The base sheet: its centre on the mat, its size, and its thickness. */
const SHEET = { x: -0.38, z: -0.12, w: 3.44, d: 2.56, t: 0.04 }
/** The clean margin the base sheet keeps around the streets and lawns. */
const MARGIN = 0.06
/** The height of the base sheet's top, which the campus stands on. */
const GROUND = SHEET.t
/** World units per floor: one card layer. About three times the model's true scale, so the floor counts read. */
const FLOOR = 0.034
/** The lawn card's thickness, and the street strips' by rank, so a wider street lies over a narrower one. */
const LAWN = 0.013
const STREET_TOP = [0, 0.018, 0.02, 0.022]
/** Half a street's width in metres, by rank. */
const STREET_HALF = [0, 2.8, 4.2, 6.2]
/** How far a layer hovers above its seat before it is laid, and a pin above the sheet before it drops. */
const DROP = 0.42
const PIN_DROP = 0.5
/** A map pin: the height of its head's centre and the head's radius. */
const PIN = { h: 0.096, r: 0.0135 }
/** The most pins and strokes the world holds. The data has 75 entrances and 1,121 footprint corners. */
const PINS = 128
const STROKES = 3072
/**
 * The pencil's digits, each one stroke of x, y pairs on a grid one wide and 1.6 high, for the floor count written
 * inside a footprint. The 4 doubles back along its bar to reach its stem.
 */
const DIGITS: Record<string, readonly number[]> = {
  '0': [0.5, 1.6, 0.12, 1.2, 0.12, 0.4, 0.5, 0, 0.88, 0.4, 0.88, 1.2, 0.5, 1.6],
  '1': [0.2, 1.25, 0.55, 1.6, 0.55, 0],
  '2': [0.1, 1.25, 0.3, 1.55, 0.65, 1.6, 0.9, 1.3, 0.8, 0.9, 0.1, 0, 0.95, 0],
  '3': [0.1, 1.4, 0.45, 1.6, 0.85, 1.4, 0.8, 1, 0.45, 0.85, 0.85, 0.65, 0.9, 0.3, 0.5, 0, 0.1, 0.2],
  '4': [0.18, 1.6, 0.08, 0.58, 0.95, 0.58, 0.7, 0.58, 0.7, 1.6, 0.7, 0],
  '5': [0.85, 1.6, 0.2, 1.6, 0.12, 0.9, 0.5, 1, 0.85, 0.8, 0.9, 0.35, 0.5, 0, 0.1, 0.2],
  '6': [0.8, 1.5, 0.45, 1.6, 0.15, 1.2, 0.1, 0.4, 0.45, 0, 0.85, 0.2, 0.9, 0.6, 0.55, 0.9, 0.12, 0.65],
  '7': [0.05, 1.6, 0.95, 1.6, 0.4, 0],
  '8': [0.5, 0.85, 0.15, 1.2, 0.5, 1.6, 0.85, 1.2, 0.5, 0.85, 0.1, 0.4, 0.5, 0, 0.9, 0.4, 0.5, 0.85],
  '9': [0.88, 0.95, 0.45, 0.7, 0.1, 1, 0.15, 1.4, 0.55, 1.6, 0.9, 1.4, 0.9, 0.5, 0.55, 0, 0.2, 0.1],
}
/** The direction the replay's wave travels in world x and z: from the sheet's far edge toward the visitor. */
const WAVE = [0.3, 0.95] as const
/**
 * The scroll's timetable. The model clears between two times on the journey clock. The four steps of the replay
 * each run between two points of the work act.
 */
const CLEAR = [0.86, 1.05] as const
const STEP = { nodes: [0.05, 0.24], cut: [0.21, 0.44], stack: [0.41, 0.78], pins: [0.74, 0.86] } as const
/** The pencil outline's strength under the finished model. */
const OUTLINE_REST = 0.5

/** The pencil's graphite, the one warm accent (the node dots, the pins, the pencil), and the mat's printed lines. */
const INK = { graphite: '#30333a', accent: '#e2492b', matLine: '#bcd99b' } as const
/** Vertex tints over the building card: a white roof, cream layers and their cut edges, and a hovered building's colour. */
const ROOF: RGB = [1, 1, 1]
const LAYER: RGB = [0.97, 0.93, 0.84]
const EDGE: RGB = [0.86, 0.82, 0.73]
const HOVER: RGB = [1, 0.42, 0.25]

/** The data's metres east and north as world x and z on the base sheet. North is -z. */
const east = (x: number) => (x - DATA.x) * METRE + SHEET.x
const south = (y: number) => -(y - DATA.y) * METRE + SHEET.z

/**
 * The row's shot of the whole mat, and the journey's shots: in on the model, up to a plan view while the model
 * clears and the footprints are drawn, down low while the floors stack, and around the central quad to finish.
 * The shadow map covers twice a shot's pool, so the pools stay small enough to keep one card's shadow sharp.
 */
const HOME: Shot = { at: [0, 0, 0.05], span: [5.9, 3.8], yaw: 0.32, pitch: 0.82, pool: 2.1 }
const KNOTS = [
  { t: 0, shot: HOME },
  { t: 0.62, shot: { at: [-0.3, 0.05, 0], span: [4.5, 3], yaw: 0.2, pitch: 0.86, pool: 1.9 } },
  { t: 1.05, shot: { at: [-0.3, 0.04, 0.14], span: [2.9, 2.15], yaw: 0.05, pitch: 1.14, pool: 1.6 } },
  { t: 1.24, shot: { at: [-0.3, 0.04, 0.2], span: [2.6, 1.9], yaw: -0.04, pitch: 1.04, pool: 1.5 } },
  { t: 1.44, shot: { at: [-0.28, 0.05, 0.24], span: [2.45, 1.6], yaw: -0.18, pitch: 0.8, pool: 1.45 } },
  { t: 1.78, shot: { at: [-0.26, 0.1, 0.3], span: [1.8, 1.05], yaw: -0.38, pitch: 0.5, pool: 1.35 } },
  { t: 1.88, shot: { at: [-0.25, 0.1, 0.31], span: [1.74, 1], yaw: -0.44, pitch: 0.48, pool: 1.35 } },
  { t: 2.42, shot: { at: [-0.27, 0.09, 0.42], span: [1.5, 0.84], yaw: -0.06, pitch: 0.44, pool: 1.3 } },
  { t: 2.92, shot: { at: [-0.26, 0.09, 0.4], span: [1.36, 0.74], yaw: 0.3, pitch: 0.42, pool: 1.3 } },
  { t: 3, shot: { at: [-0.26, 0.09, 0.4], span: [1.33, 0.72], yaw: 0.34, pitch: 0.42, pool: 1.3 } },
] as const

/** A mesh under construction: indexed positions, normals, and vertex colours. */
interface Shell { position: number[]; normal: number[]; color: number[]; index: number[] }
const createShell = (): Shell => ({ position: [], normal: [], color: [], index: [] })
const vertex = (shell: Shell, x: number, y: number, z: number, nx: number, ny: number, nz: number, c: RGB, shade = 1) => {
  shell.position.push(x, y, z)
  shell.normal.push(nx, ny, nz)
  shell.color.push(c[0] * shade, c[1] * shade, c[2] * shade)
  return shell.position.length / 3 - 1
}
const toGeometry = (shell: Shell) => {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(shell.position, 3))
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(shell.normal, 3))
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(shell.color, 3))
  geometry.setIndex(shell.index)
  return geometry
}

/** Twice the area of a ring of x, z pairs, positive when it runs counter-clockwise seen from above. */
const doubleArea = (ring: readonly number[]) => {
  let sum = 0
  for (let i = 0; i < ring.length; i += 2) {
    const j = (i + 2) % ring.length
    sum += ring[i] * -ring[j + 1] - ring[j] * -ring[i + 1]
  }
  return sum
}
/** A ring of x, z pairs running counter-clockwise seen from above. */
const counterClockwise = (ring: number[]) => {
  if (doubleArea(ring) >= 0) return ring
  const reversed: number[] = []
  for (let i = ring.length - 2; i >= 0; i -= 2) reversed.push(ring[i], ring[i + 1])
  return reversed
}

/**
 * Adds a piece of card cut to `ring` (x, z pairs, counter-clockwise from above) lying between y0 and y1: its face
 * and its cut edge. The edge darkens toward its foot by `seam`, which draws a line where one card lies on another.
 */
function card(shell: Shell, ring: readonly number[], y0: number, y1: number, face: RGB, edge: RGB, seam = 1) {
  const n = ring.length / 2
  const first = shell.position.length / 3
  const contour: THREE.Vector2[] = []
  for (let i = 0; i < n; i++) {
    vertex(shell, ring[i * 2], y1, ring[i * 2 + 1], 0, 1, 0, face)
    contour.push(new THREE.Vector2(ring[i * 2], -ring[i * 2 + 1]))
  }
  for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(contour, [])) shell.index.push(first + a, first + b, first + c)
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    const ax = ring[i * 2]
    const az = ring[i * 2 + 1]
    const bx = ring[j * 2]
    const bz = ring[j * 2 + 1]
    const length = Math.hypot(bx - ax, bz - az) || 1
    const nx = -(bz - az) / length
    const nz = (bx - ax) / length
    const a0 = vertex(shell, ax, y0, az, nx, 0, nz, edge, seam)
    const b0 = vertex(shell, bx, y0, bz, nx, 0, nz, edge, seam)
    const b1 = vertex(shell, bx, y1, bz, nx, 0, nz, edge)
    const a1 = vertex(shell, ax, y1, az, nx, 0, nz, edge)
    shell.index.push(a0, b0, b1, a0, b1, a1)
  }
}

/** Adds a strip of card `half` wide on each side of `line` (x, z pairs), from y0 up to y1, with mitred corners. */
function strip(shell: Shell, line: readonly number[], half: number, y0: number, y1: number, face: RGB, edge: RGB) {
  const n = line.length / 2
  const left: number[] = []
  const right: number[] = []
  for (let i = 0; i < n; i++) {
    const px = line[i * 2]
    const pz = line[i * 2 + 1]
    // The left-hand normals of the segments into and out of this point, and their mitre.
    let ix = 0, iz = 0, ox = 0, oz = 0
    if (i > 0) {
      const dx = px - line[i * 2 - 2]
      const dz = pz - line[i * 2 - 1]
      const length = Math.hypot(dx, dz) || 1
      ix = dz / length
      iz = -dx / length
    }
    if (i < n - 1) {
      const dx = line[i * 2 + 2] - px
      const dz = line[i * 2 + 3] - pz
      const length = Math.hypot(dx, dz) || 1
      ox = dz / length
      oz = -dx / length
    }
    if (i === 0) { ix = ox; iz = oz }
    if (i === n - 1) { ox = ix; oz = iz }
    let mx = ix + ox
    let mz = iz + oz
    const length = Math.hypot(mx, mz) || 1
    mx /= length
    mz /= length
    const reach = half / Math.max(0.5, mx * ix + mz * iz)
    left.push(px + mx * reach, pz + mz * reach)
    right.push(px - mx * reach, pz - mz * reach)
  }
  for (let i = 0; i < n - 1; i++) {
    const j = i + 1
    const l0 = vertex(shell, left[i * 2], y1, left[i * 2 + 1], 0, 1, 0, face)
    const r0 = vertex(shell, right[i * 2], y1, right[i * 2 + 1], 0, 1, 0, face)
    const l1 = vertex(shell, left[j * 2], y1, left[j * 2 + 1], 0, 1, 0, face)
    const r1 = vertex(shell, right[j * 2], y1, right[j * 2 + 1], 0, 1, 0, face)
    shell.index.push(r0, r1, l1, r0, l1, l0)
    const dx = line[j * 2] - line[i * 2]
    const dz = line[j * 2 + 1] - line[i * 2 + 1]
    const length = Math.hypot(dx, dz) || 1
    const nx = dz / length
    const nz = -dx / length
    // The strip's two cut edges, each facing away from its centre line.
    const ra = vertex(shell, right[i * 2], y0, right[i * 2 + 1], -nx, 0, -nz, edge)
    const rb = vertex(shell, right[j * 2], y0, right[j * 2 + 1], -nx, 0, -nz, edge)
    const rc = vertex(shell, right[j * 2], y1, right[j * 2 + 1], -nx, 0, -nz, edge)
    const rd = vertex(shell, right[i * 2], y1, right[i * 2 + 1], -nx, 0, -nz, edge)
    shell.index.push(ra, rb, rc, ra, rc, rd)
    const la = vertex(shell, left[j * 2], y0, left[j * 2 + 1], nx, 0, nz, edge)
    const lb = vertex(shell, left[i * 2], y0, left[i * 2 + 1], nx, 0, nz, edge)
    const lc = vertex(shell, left[i * 2], y1, left[i * 2 + 1], nx, 0, nz, edge)
    const ld = vertex(shell, left[j * 2], y1, left[j * 2 + 1], nx, 0, nz, edge)
    shell.index.push(la, lb, lc, la, lc, ld)
  }
}

/** Clips a closed ring of x, z pairs to a rectangle, one side at a time. Returns an empty ring if none is inside. */
function clipRing(ring: readonly number[], x0: number, z0: number, x1: number, z1: number) {
  let points: readonly number[] = ring
  const sides: [number, number, number][] = [[0, x0, 1], [0, x1, -1], [1, z0, 1], [1, z1, -1]]
  for (const [axis, limit, sign] of sides) {
    const kept: number[] = []
    const n = points.length / 2
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n
      const ax = points[i * 2]
      const az = points[i * 2 + 1]
      const bx = points[j * 2]
      const bz = points[j * 2 + 1]
      const da = ((axis ? az : ax) - limit) * sign
      const db = ((axis ? bz : bx) - limit) * sign
      if (da >= 0) kept.push(ax, az)
      if (da >= 0 !== db >= 0) {
        const t = da / (da - db)
        kept.push(ax + (bx - ax) * t, az + (bz - az) * t)
      }
    }
    points = kept
    if (points.length < 6) return []
  }
  return points
}

/** Clips an open line of x, z pairs to a rectangle and returns the pieces that lie inside it. */
function clipLine(line: readonly number[], x0: number, z0: number, x1: number, z1: number) {
  const pieces: number[][] = []
  let piece: number[] = []
  const close = () => {
    if (piece.length >= 4) pieces.push(piece)
    piece = []
  }
  for (let i = 0; i + 3 < line.length; i += 2) {
    const ax = line[i]
    const az = line[i + 1]
    const dx = line[i + 2] - ax
    const dz = line[i + 3] - az
    let t0 = 0
    let t1 = 1
    let inside = true
    for (const [p, q] of [[-dx, ax - x0], [dx, x1 - ax], [-dz, az - z0], [dz, z1 - az]]) {
      if (p === 0) inside = inside && q >= 0
      else if (p < 0) t0 = Math.max(t0, q / p)
      else t1 = Math.min(t1, q / p)
    }
    if (!inside || t0 >= t1) {
      close()
      continue
    }
    if (t0 > 0 || piece.length === 0) {
      close()
      piece.push(ax + dx * t0, az + dz * t0)
    }
    piece.push(ax + dx * t1, az + dz * t1)
    if (t1 < 1) close()
  }
  close()
  return pieces
}

/** Spaced capitals from x, the way a label is set. */
function caps(g: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, tracking = 0.12, weight = 600, family: string = FONT.mono) {
  g.font = `${weight} ${size}px ${family}`
  g.textBaseline = 'middle'
  g.textAlign = 'left'
  let at = x
  for (const c of text) {
    g.fillText(c, at, y)
    at += g.measureText(c).width + size * tracking
  }
}

const scene: IslandFactory = (ctx) => {
  // One lamp high over the mat's near left, so every card throws a clear shadow to its right, with a pale fill that
  // carries a little of the mat's green. Contact darkening starts at the sheet's top, so a wall deepens toward its foot.
  const world = createWorld(ctx, {
    look: {
      keyFrom: [-0.6, 0.82, 0.5], key: '#fff6e8', keyPower: 1.04,
      sky: '#f2f0ea', ground: '#c4cbbb', fillPower: 0.4,
      boxFrom: [0.85, 0.5, -0.2], box: '#dfe9ff', boxPower: 0.45,
      backdrop: '#000000', fog: [60, 120], ao: [GROUND, 0.1, 0.3], poolDim: 0.7,
    },
    home: HOME,
    knots: KNOTS,
    atlas: [2048, 1024],
  })
  const { atlas } = world
  const random = mulberry32(1900)
  const up = new THREE.Vector3(0, 1, 0)

  const matGreen = world.surface({ color: '#1e5a44', pattern: 'mat', scale: 10, roughness: 0.62, bump: 0.25 })
  const matGrid = world.surface({ color: '#1e5a44', tone: INK.matLine, pattern: 'mat', scale: 10, roughness: 0.62, bump: 0.25 })
  const matCore = world.surface({ color: '#0e1512', roughness: 0.8 })
  const sheetCard = world.surface({ color: '#ece2ca', tone: '#e3d8bd', pattern: 'paper', scale: 4, roughness: 0.95, bump: 0.15 })
  const buildingCard = world.surface({ color: '#fbf9f2', tone: '#f0ebdd', pattern: 'paper', scale: 5, roughness: 0.95, bump: 0.2 })
  const lawnCard = world.surface({ color: '#a6c48a', tone: '#93b578', pattern: 'paper', scale: 4, roughness: 0.95, bump: 0.3 })
  const streetCard = world.surface({ color: '#a3a29c', tone: '#8f8e88', pattern: 'paper', scale: 4, roughness: 0.95, bump: 0.3 })
  const steel = world.surface({ color: '#dfe2e5', pattern: 'brushed', scale: 2.2, roughness: 0.24, metalness: 0.85, bump: 0.1 })
  const aluminium = world.surface({ color: '#b4b8bd', pattern: 'brushed', scale: 5, roughness: 0.36, metalness: 0.9, bump: 0.1 })
  const knurled = world.surface({ color: '#aeb2b7', pattern: 'knurl', scale: 46, roughness: 0.42, metalness: 0.9, bump: 0.8 })
  const blade = world.surface({ color: '#dfe3e6', roughness: 0.16, metalness: 1 })
  const pinHead = world.surface({ color: INK.accent, roughness: 0.28, coat: 0.6 })
  const matPrint = world.surface({ color: '#000000', map: atlas.texture, mapMode: 'decal', ink: INK.matLine, roughness: 0.7, decal: true, opacity: 0.85 })
  const engraved = world.surface({ color: '#000000', map: atlas.texture, mapMode: 'decal', ink: '#1b1d20', roughness: 0.6, decal: true })
  const printed = world.surface({ color: '#000000', map: atlas.texture, mapMode: 'print', roughness: 0.9, decal: true })

  // The mat: three plies with a dark core, and the printed grid inside a plain margin.
  const outline = new THREE.Shape()
  const hw = MAT.w / 2
  const hd = MAT.d / 2
  outline.moveTo(-hw + MAT.r, -hd)
  outline.lineTo(hw - MAT.r, -hd)
  outline.absarc(hw - MAT.r, -hd + MAT.r, MAT.r, -Math.PI / 2, 0, false)
  outline.lineTo(hw, hd - MAT.r)
  outline.absarc(hw - MAT.r, hd - MAT.r, MAT.r, 0, Math.PI / 2, false)
  outline.lineTo(-hw + MAT.r, hd)
  outline.absarc(-hw + MAT.r, hd - MAT.r, MAT.r, Math.PI / 2, Math.PI, false)
  outline.lineTo(-hw, -hd + MAT.r)
  outline.absarc(-hw + MAT.r, -hd + MAT.r, MAT.r, Math.PI, Math.PI * 1.5, false)
  const ply = (thickness: number, top: number, material: THREE.Material, bevel: number) => {
    const extruded = new THREE.ExtrudeGeometry(outline, { depth: thickness - bevel * 2, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 10 })
    extruded.rotateX(-Math.PI / 2).translate(0, top - thickness + bevel, 0)
    const mesh = world.mesh(toCreasedNormals(extruded, 0.6), material)
    extruded.dispose()
    world.scene.add(mesh)
    return mesh
  }
  const skin = MAT.t * 0.36
  ply(skin, 0, matGreen, 0.007)
  ply(MAT.t - skin * 2, -skin, matCore, 0)
  ply(skin, skin - MAT.t, matGreen, 0.007)
  // The grid's object coordinates start at its near left corner, so its heavy lines fall on every fifth cell.
  const grid = world.bare(world.mesh(new THREE.PlaneGeometry(FIELD.w, FIELD.d).rotateX(-Math.PI / 2).translate(FIELD.w / 2, 0, -FIELD.d / 2), matGrid))
  grid.position.set(-FIELD.w / 2, 0.0012, FIELD.d / 2)
  world.scene.add(grid)

  // The mat's printed marks: a frame around the grid, a tick per cell outside it, and three angle guides.
  const marks = world.ink({ capacity: 400, color: INK.matLine, width: 0.007, opacity: 0.7 })
  const fx = FIELD.w / 2
  const fz = FIELD.d / 2
  const markY = 0.003
  marks.line([new THREE.Vector3(-fx, markY, -fz), new THREE.Vector3(fx, markY, -fz), new THREE.Vector3(fx, markY, fz), new THREE.Vector3(-fx, markY, fz)], { closed: true, width: 1.5 })
  for (let i = 0; i <= FIELD.w / FIELD.cell; i++) {
    const x = -fx + i * FIELD.cell
    const length = i % 5 === 0 ? 0.07 : 0.035
    marks.line([new THREE.Vector3(x, markY, fz), new THREE.Vector3(x, markY, fz + length)])
    marks.line([new THREE.Vector3(x, markY, -fz), new THREE.Vector3(x, markY, -fz - length)])
  }
  for (let i = 0; i <= FIELD.d / FIELD.cell; i++) {
    const z = fz - i * FIELD.cell
    const length = i % 5 === 0 ? 0.07 : 0.035
    marks.line([new THREE.Vector3(-fx, markY, z), new THREE.Vector3(-fx - length, markY, z)])
    marks.line([new THREE.Vector3(fx, markY, z), new THREE.Vector3(fx + length, markY, z)])
  }
  for (const degrees of [30, 45, 60]) {
    const slope = Math.tan((degrees * Math.PI) / 180)
    const run = Math.min(FIELD.w, FIELD.d / slope)
    marks.line([new THREE.Vector3(-fx, markY, fz), new THREE.Vector3(-fx + run, markY, fz - run * slope)], { alpha: 0.7 })
  }
  // Old knife scores in the mat beside the sheet, most of them cut along a ruler laid square to the grid.
  for (let i = 0; i < 11; i++) {
    const x = 1.46 + random() * 0.7
    const z = -1.05 + random() * 2.3
    const heading = (random() < 0.5 ? 0 : Math.PI / 2) + (random() - 0.5) * 0.3
    const half = 0.08 + random() * 0.22
    const dx = Math.cos(heading) * half
    const dz = Math.sin(heading) * half
    marks.line([new THREE.Vector3(x - dx, markY, z - dz), new THREE.Vector3(x + dx, markY, z + dz)], { color: '#6fa58a', width: 0.45, alpha: 0.55 })
  }
  // The grid's numbers, every fifth cell along the near and left margins.
  const prints: THREE.BufferGeometry[] = []
  const numeral = (value: number, x: number, z: number) => {
    const region = atlas.draw(64, 40, (g, w, h) => {
      g.fillStyle = '#fff'
      g.font = `600 30px ${FONT.mono}`
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      g.fillText(String(value), w / 2, h / 2 + 2)
    })
    prints.push(atlas.plane(region, 0.1).rotateX(-Math.PI / 2).translate(x, 0.002, z))
  }
  for (let i = 0; i <= 45; i += 5) numeral(i, -fx + i * FIELD.cell, fz + 0.125)
  for (let i = 5; i <= 30; i += 5) numeral(i, -fx - 0.14, fz - i * FIELD.cell)
  const numerals = new THREE.BufferGeometry()
  {
    // The quads share one mesh, so the mat's lettering is one draw call.
    const position: number[] = []
    const normal: number[] = []
    const uv: number[] = []
    const index: number[] = []
    for (const quad of prints) {
      const base = position.length / 3
      position.push(...(quad.getAttribute('position').array as Float32Array))
      normal.push(...(quad.getAttribute('normal').array as Float32Array))
      uv.push(...(quad.getAttribute('uv').array as Float32Array))
      for (const i of quad.getIndex()!.array) index.push(base + i)
      quad.dispose()
    }
    numerals.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
    numerals.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3))
    numerals.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    numerals.setIndex(index)
  }
  world.scene.add(world.bare(world.mesh(numerals, matPrint)))

  // The base sheet the campus stands on.
  const sheet = world.box(SHEET.w, SHEET.t, SHEET.d, sheetCard, 0.004)
  sheet.position.set(SHEET.x, SHEET.t / 2, SHEET.z)
  world.scene.add(sheet)

  // The neatline: a pencil frame where the streets and lawns stop short of the sheet's edge.
  {
    const x0 = SHEET.x - SHEET.w / 2 + MARGIN
    const x1 = SHEET.x + SHEET.w / 2 - MARGIN
    const z0 = SHEET.z - SHEET.d / 2 + MARGIN
    const z1 = SHEET.z + SHEET.d / 2 - MARGIN
    const y = GROUND + 0.001
    marks.line([new THREE.Vector3(x0, y, z0), new THREE.Vector3(x1, y, z0), new THREE.Vector3(x1, y, z1), new THREE.Vector3(x0, y, z1)], { closed: true, color: INK.graphite, width: 0.7 })
  }

  // The craft knife: a turned handle, a knurled grip, a collet, and a blade, lying beside the sheet.
  const knife = new THREE.Group()
  const along = (geometry: THREE.BufferGeometry, x: number) => geometry.rotateZ(-Math.PI / 2).translate(x, 0, 0)
  knife.add(
    world.mesh(along(new THREE.CylinderGeometry(0.034, 0.034, 0.78, 28), 0.43), aluminium),
    world.mesh(along(new THREE.CylinderGeometry(0.034, 0.026, 0.04, 28), 0.02), aluminium),
    world.mesh(along(new THREE.CylinderGeometry(0.039, 0.039, 0.28, 28), 0.96), knurled),
    world.mesh(along(new THREE.CylinderGeometry(0.02, 0.039, 0.09, 28), 1.145), aluminium),
    world.mesh(along(new THREE.CylinderGeometry(0.022, 0.022, 0.02, 28), 1.2), aluminium),
  )
  const profile = new THREE.Shape([new THREE.Vector2(0, -0.026), new THREE.Vector2(0.09, -0.026), new THREE.Vector2(0.34, 0.026), new THREE.Vector2(0, 0.026)])
  knife.add(world.mesh(new THREE.ExtrudeGeometry(profile, { depth: 0.005, bevelEnabled: false }).translate(1.17, 0, -0.0025).rotateX(-Math.PI / 2), blade))
  knife.position.set(1.86, 0.039, 0.16)
  knife.rotation.y = 1.4
  world.scene.add(knife)

  // The steel ruler along the mat's near edge, with its engraved scale.
  const RULER = { l: 1.6, w: 0.2, t: 0.016 }
  const ruler = new THREE.Group()
  ruler.add(world.box(RULER.l, RULER.t, RULER.w, steel, 0.003))
  const scalePrint = atlas.draw(1600, 200, (g, w) => {
    g.fillStyle = '#fff'
    // Fifteen centimetres at the mat's scale: a tick per millimetre along the far edge.
    const cm = (w - 100) / 15
    for (let i = 0; i <= 150; i++) {
      const x = 50 + (i * cm) / 10
      const length = i % 10 === 0 ? 70 : i % 5 === 0 ? 50 : 32
      g.fillRect(x - 1.5, 0, 3, length)
    }
    g.font = `600 44px ${FONT.mono}`
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    for (let i = 1; i <= 15; i++) g.fillText(String(i), 50 + i * cm, 112)
  })
  const scaleMesh = world.bare(world.mesh(atlas.plane(scalePrint, RULER.l).rotateX(-Math.PI / 2), engraved))
  scaleMesh.position.y = RULER.t / 2 + 0.0006
  ruler.add(scaleMesh)
  ruler.position.set(-1.22, RULER.t / 2, 1.385)
  ruler.rotation.y = 0.022
  world.scene.add(ruler)

  // The title card: the model's name, a scale bar true to the model, north, and the map data's credit.
  const TITLE = { w: 0.8, d: 0.3333 }
  const titlePrint = atlas.draw(960, 400, (g, w, h) => {
    g.fillStyle = INK.graphite
    g.font = `700 104px ${FONT.display}`
    g.textAlign = 'left'
    g.textBaseline = 'middle'
    g.fillText('CMUMaps', 44, 92)
    caps(g, 'CARNEGIE MELLON CAMPUS', 48, 178, 30, 0.16)
    // 100 m of the campus is 0.27 world units, and the card prints 1,200 px per unit.
    const bar = 100 * METRE * 1200
    g.fillRect(48, 236, bar * 2, 4)
    g.fillRect(48, 236, bar, 16)
    for (const [k, label] of [[0, '0'], [1, '100'], [2, '200 m']] as const) {
      g.fillRect(48 + k * bar - 2, 226, 4, 30)
      caps(g, label, 48 + k * bar - 8, 284, 24, 0.06, 500)
    }
    caps(g, 'Map data © OpenStreetMap contributors', 48, h - 46, 24, 0.02, 500)
    // North is the card's far edge, as it is the sheet's.
    g.fillStyle = INK.accent
    g.beginPath()
    g.moveTo(w - 96, 60)
    g.lineTo(w - 62, 170)
    g.lineTo(w - 96, 146)
    g.lineTo(w - 130, 170)
    g.closePath()
    g.fill()
    g.fillStyle = INK.graphite
    g.font = `700 46px ${FONT.display}`
    g.textAlign = 'center'
    g.fillText('N', w - 96, 214)
  })
  const title = new THREE.Group()
  title.add(world.box(TITLE.w, 0.014, TITLE.d, sheetCard, 0.002))
  const titleFace = world.bare(world.mesh(atlas.plane(titlePrint, TITLE.w).rotateX(-Math.PI / 2), printed))
  titleFace.position.y = 0.0076
  title.add(titleFace)
  title.position.set(0.1, 0.007, 1.4)
  world.scene.add(title)

  // The pencil that drew the footprints: a hexagonal body in the accent's lacquer, cut back to wood and graphite.
  const pencil = new THREE.Group()
  const lacquer = world.surface({ color: INK.accent, roughness: 0.34, coat: 0.5 })
  const cedar = world.surface({ color: '#e3c597', tone: '#c9a572', pattern: 'wood', scale: 7, roughness: 0.7 })
  const lead = world.surface({ color: '#2b2c30', roughness: 0.42, metalness: 0.35 })
  const hexagon = new THREE.CylinderGeometry(0.033, 0.033, 1.02, 6).toNonIndexed()
  hexagon.computeVertexNormals()
  pencil.add(
    world.mesh(along(hexagon, 0.51), lacquer),
    world.mesh(along(new THREE.CylinderGeometry(0.009, 0.031, 0.11, 18), 1.075), cedar),
    world.mesh(along(new THREE.CylinderGeometry(0.001, 0.009, 0.034, 12), 1.147), lead),
    world.mesh(along(new THREE.CylinderGeometry(0.029, 0.029, 0.012, 18), -0.006), cedar),
  )
  pencil.position.set(2.1, 0.0286, 1.52)
  pencil.rotation.y = Math.PI - 0.1
  world.scene.add(pencil)

  // Scraps beside the knife: strips left over from the streets and a corner of the lawn card.
  const scraps: [number, number, number, number, number, THREE.Material][] = [
    [0.62, 0.034, 1.72, 0.5, 0.5, streetCard],
    [0.5, 0.026, 1.9, 0.44, -0.24, streetCard],
    [0.4, 0.04, 1.56, 0.36, 1.1, streetCard],
  ]
  scraps.forEach(([length, width, x, z, turn, material], k) => {
    const scrap = world.box(length, 0.012, width, material, 0.001)
    scrap.position.set(x, 0.006 + k * 0.012, z)
    scrap.rotation.y = turn
    world.scene.add(scrap)
  })
  const corner = createShell()
  card(corner, counterClockwise([0, 0, 0.42, 0.05, 0.36, 0.3, 0.2, 0.36, 0.03, 0.24]), 0, 0.012, ROOF, ROOF)
  const lawnScrap = world.mesh(toGeometry(corner), lawnCard)
  lawnScrap.position.set(1.52, 0, -1.2)
  lawnScrap.rotation.y = 0.5
  world.scene.add(lawnScrap)

  // Map pins: a ball head on a steel needle. One mesh holds every head and another every needle.
  const heads = world.instances(new THREE.SphereGeometry(PIN.r, 18, 12).translate(0, PIN.h, 0), pinHead, PINS)
  const needles = world.instances(new THREE.CylinderGeometry(0.0022, 0.0014, PIN.h + 0.01, 6).translate(0, PIN.h / 2 - 0.005, 0), steel, PINS)
  const pinX = new Float32Array(PINS)
  const pinY = new Float32Array(PINS)
  const pinZ = new Float32Array(PINS)
  const pinTurn = Array.from({ length: PINS }, () => new THREE.Quaternion())
  const pinBuilding = new Int16Array(PINS).fill(-1)
  const pinSeat = new Float32Array(PINS).fill(-1)
  const pinAt = new THREE.Vector3()
  const pinScale = new THREE.Vector3()
  const pinMatrix = new THREE.Matrix4()
  const lean = new THREE.Vector3()
  let pins = 0
  const addPin = (x: number, y: number, z: number, tilt: number, building: number) => {
    if (pins >= PINS) return
    pinX[pins] = x
    pinY[pins] = y
    pinZ[pins] = z
    const heading = random() * Math.PI * 2
    pinTurn[pins].setFromAxisAngle(lean.set(Math.cos(heading), 0, Math.sin(heading)), tilt)
    pinBuilding[pins] = building
    pins++
  }
  // A pin at `s` of its drop: 0 above the sheet and out of sight, 1 pushed home. It sinks a hair too deep as it
  // lands and comes back up to its seat.
  const setPin = (j: number, s: number) => {
    if (pinSeat[j] === s) return false
    pinSeat[j] = s
    pinAt.set(pinX[j], pinY[j] + (1 - easeOut(s)) * (PIN_DROP - 0.06) + (1 - seat(s)) * 0.06, pinZ[j])
    pinScale.setScalar(smooth(ramp(s, 0, 0.3)))
    pinMatrix.compose(pinAt, pinTurn[j], pinScale)
    heads.setMatrixAt(j, pinMatrix)
    needles.setMatrixAt(j, pinMatrix)
    return true
  }
  // Three spare pins stand in the mat by the title card.
  addPin(0.68, 0, 1.29, 0.3, -1)
  addPin(0.76, 0, 1.38, 0.22, -1)
  addPin(0.65, 0, 1.45, 0.36, -1)
  const spares = pins
  for (let j = 0; j < spares; j++) setPin(j, 1)
  heads.count = pins
  needles.count = pins
  world.scene.add(heads, needles)

  // The replay's two inks: the OpenStreetMap nodes as dots, and the pencil line around each footprint.
  const nodes = world.ink({ capacity: STROKES, color: INK.accent, width: 0.015, minPx: 1.8 })
  const traced = world.ink({ capacity: STROKES, color: INK.graphite, width: 0.0062, minPx: 1 })
  nodes.opacity(0)

  // The campus, built when its data arrives.
  let count = 0
  let layers = 0
  let position: THREE.BufferAttribute | null = null
  let tints: THREE.BufferAttribute | null = null
  let rest = new Float32Array(0)
  let baseTint = new Float32Array(0)
  let layerStart = new Uint32Array(1)
  let layerBuilding = new Uint16Array(0)
  let layerLevel = new Uint8Array(0)
  let layerSeat = new Float32Array(0)
  let layerLean = new Float32Array(0)
  let firstVertex = new Uint32Array(1)
  let floors = new Uint8Array(0)
  let order = new Float32Array(0)
  let centreX = new Float32Array(0)
  let centreZ = new Float32Array(0)
  let bounds = new Float32Array(0)
  let seated = new Float32Array(0)
  let footprints: number[][][] = []
  /** The building the work act's callout points at: the university centre. */
  let anchored = 0
  let loaded = false
  let failed = false
  let disposed = false
  world.keep({ dispose: () => { disposed = true } })

  const build = async (data: Campus) => {
    count = data.buildings.length
    anchored = Math.max(0, data.buildings.findIndex((b) => b.code === 'CUC'))
    floors = new Uint8Array(count)
    order = new Float32Array(count)
    centreX = new Float32Array(count)
    centreZ = new Float32Array(count)
    bounds = new Float32Array(count * 4)
    seated = new Float32Array(count)
    firstVertex = new Uint32Array(count + 1)
    footprints = data.buildings.map((b) => b.rings.map((ring) => {
      // A ring repeats its first point at its end.
      const flat: number[] = []
      for (let i = 0; i < ring.length - 1; i++) flat.push(east(ring[i][0]), south(ring[i][1]))
      return counterClockwise(flat)
    }).filter((ring) => ring.length >= 6))
    layers = data.buildings.reduce((sum, b, i) => sum + Math.max(1, b.floors) * footprints[i].length, 0)
    layerStart = new Uint32Array(layers + 1)
    layerBuilding = new Uint16Array(layers)
    layerLevel = new Uint8Array(layers)
    layerSeat = new Float32Array(layers).fill(1)
    layerLean = new Float32Array(layers * 2)

    // Buildings: one card per floor on the footprint. Each card is set down a little out of true, as a hand lays it.
    const shell = createShell()
    let layer = 0
    let far = -Infinity
    let near = Infinity
    data.buildings.forEach((b, i) => {
      floors[i] = Math.max(1, b.floors)
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, sx = 0, sz = 0, n = 0
      for (const ring of footprints[i]) {
        for (let k = 0; k < ring.length; k += 2) {
          x0 = Math.min(x0, ring[k])
          x1 = Math.max(x1, ring[k])
          z0 = Math.min(z0, ring[k + 1])
          z1 = Math.max(z1, ring[k + 1])
          sx += ring[k]
          sz += ring[k + 1]
          n++
        }
      }
      centreX[i] = n ? sx / n : 0
      centreZ[i] = n ? sz / n : 0
      bounds.set([x0, x1, z0, z1], i * 4)
      order[i] = centreX[i] * WAVE[0] + centreZ[i] * WAVE[1]
      far = Math.max(far, order[i])
      near = Math.min(near, order[i])
      firstVertex[i] = shell.position.length / 3
      for (const ring of footprints[i]) {
        for (let level = 0; level < floors[i]; level++) {
          const turn = (random() - 0.5) * 0.034
          const dx = (random() - 0.5) * 0.0056
          const dz = (random() - 0.5) * 0.0056
          const cos = Math.cos(turn)
          const sin = Math.sin(turn)
          const placed: number[] = []
          for (let k = 0; k < ring.length; k += 2) {
            const rx = ring[k] - centreX[i]
            const rz = ring[k + 1] - centreZ[i]
            placed.push(centreX[i] + rx * cos - rz * sin + dx, centreZ[i] + rx * sin + rz * cos + dz)
          }
          const tone = 0.95 + random() * 0.05
          const top = level === floors[i] - 1
          const body: RGB = [LAYER[0] * tone, LAYER[1] * tone, LAYER[2] * tone]
          const edge: RGB = [EDGE[0] * tone, EDGE[1] * tone, EDGE[2] * tone]
          layerStart[layer] = shell.position.length / 3
          layerBuilding[layer] = i
          layerLevel[layer] = level
          const heading = random() * Math.PI * 2
          layerLean[layer * 2] = Math.cos(heading)
          layerLean[layer * 2 + 1] = Math.sin(heading)
          card(shell, placed, GROUND + level * FLOOR, GROUND + (level + 1) * FLOOR, top ? ROOF : body, edge, 0.72)
          layer++
        }
      }
    })
    layerStart[layer] = shell.position.length / 3
    firstVertex[count] = shell.position.length / 3
    for (let i = 0; i < count; i++) {
      order[i] = (order[i] - near) / Math.max(1e-6, far - near)
      seated[i] = floors[i]
    }
    const buildings = toGeometry(shell)
    position = buildings.getAttribute('position') as THREE.BufferAttribute
    tints = buildings.getAttribute('color') as THREE.BufferAttribute
    position.setUsage(THREE.DynamicDrawUsage)
    tints.setUsage(THREE.DynamicDrawUsage)
    rest = new Float32Array(position.array as Float32Array)
    baseTint = new Float32Array(tints.array as Float32Array)
    const campus = new THREE.Group()
    const stacks = world.mesh(buildings, buildingCard)
    // The layers move, so the mesh's first bounds would cull it wrongly.
    stacks.frustumCulled = false
    campus.add(stacks)

    // Lawns and streets, cut at the neatline that leaves the sheet a clean margin.
    const x0 = SHEET.x - SHEET.w / 2 + MARGIN
    const x1 = SHEET.x + SHEET.w / 2 - MARGIN
    const z0 = SHEET.z - SHEET.d / 2 + MARGIN
    const z1 = SHEET.z + SHEET.d / 2 - MARGIN
    const lawns = createShell()
    for (const area of data.green) {
      const flat: number[] = []
      for (let i = 0; i < area.length - 1; i++) flat.push(east(area[i][0]), south(area[i][1]))
      const clipped = clipRing(counterClockwise(flat), x0, z0, x1, z1)
      if (clipped.length >= 6 && Math.abs(doubleArea(clipped)) > 1e-5) card(lawns, clipped, GROUND, GROUND + LAWN, ROOF, [0.86, 0.86, 0.86])
    }
    campus.add(world.mesh(toGeometry(lawns), lawnCard))
    const streets = createShell()
    for (const street of data.streets) {
      const rank = Math.min(3, Math.max(1, street.rank))
      const flat: number[] = []
      for (const [x, y] of street.line) flat.push(east(x), south(y))
      // An arterial is cut from a darker grey than a local street.
      const shade = 1.08 - rank * 0.1
      const face: RGB = [shade, shade, shade]
      const edge: RGB = [shade * 0.8, shade * 0.8, shade * 0.8]
      for (const piece of clipLine(flat, x0, z0, x1, z1)) strip(streets, piece, STREET_HALF[rank] * METRE, GROUND, GROUND + STREET_TOP[rank], face, edge)
    }
    campus.add(world.mesh(toGeometry(streets), streetCard))

    // The offcut: a sheet of the building card with the holes three footprints left in it.
    const OFFCUT = { w: 0.8, d: 0.6 }
    const corners = [[-1, -1, 0, 0], [1, -1, 0, 0], [1, 1, 0, -0.08], [1, 1, -0.2, 0], [-1, 1, 0, 0]]
    const blank = new THREE.Shape(corners.map(([x, y, dx, dy]) => new THREE.Vector2((x * OFFCUT.w) / 2 + dx, (y * OFFCUT.d) / 2 + dy)))
    const wanted: [string, number, number][] = [['WEH', -0.2, 0.12], ['CUC', 0.17, -0.02], ['HH', -0.2, -0.16]]
    for (const [code, x, y] of wanted) {
      const i = data.buildings.findIndex((b) => b.code === code)
      const ring = i < 0 ? null : footprints[i][0]
      if (!ring) continue
      const hole = new THREE.Path()
      for (let k = 0; k < ring.length; k += 2) {
        const px = x + ring[k] - centreX[i]
        const py = y - (ring[k + 1] - centreZ[i])
        if (k) hole.lineTo(px, py)
        else hole.moveTo(px, py)
      }
      hole.closePath()
      blank.holes.push(hole)
    }
    const offcut = world.mesh(new THREE.ExtrudeGeometry(blank, { depth: 0.013, bevelEnabled: false }).rotateX(-Math.PI / 2), buildingCard)
    offcut.position.set(1.8, 0, 1.0)
    offcut.rotation.y = -0.16
    campus.add(offcut)

    await ctx.compile(campus)
    if (disposed) return
    world.scene.add(campus)

    // The replay's strokes, timed by each building's place in the wave: a dot per corner, the outline, and then the
    // floor count, written where the footprint has the most room.
    const at = new THREE.Vector3()
    const path: THREE.Vector3[] = []
    const inkY = GROUND + 0.0015
    data.buildings.forEach((_, i) => {
      const drawn = order[i] * 0.74 + 0.015
      for (const ring of footprints[i]) {
        const n = ring.length / 2
        path.length = 0
        for (let k = 0; k < n; k++) {
          at.set(ring[k * 2], inkY, ring[k * 2 + 1])
          nodes.dot(at, { from: order[i] * 0.84 + (k / n) * 0.13 + 0.015 })
          path.push(at.clone())
        }
        traced.line(path, { closed: true, from: drawn, to: drawn + 0.17 })
      }
      // The roomiest spot is the point of a grid over the bounds that lies farthest inside the outline.
      let room = 0
      let px = 0
      let pz = 0
      for (let gx = 1; gx < 12; gx++) {
        for (let gz = 1; gz < 12; gz++) {
          const x = bounds[i * 4] + ((bounds[i * 4 + 1] - bounds[i * 4]) * gx) / 12
          const z = bounds[i * 4 + 2] + ((bounds[i * 4 + 3] - bounds[i * 4 + 2]) * gz) / 12
          if (!within(i, x, z)) continue
          let clear = Infinity
          for (const ring of footprints[i]) {
            for (let k = 0; k < ring.length; k += 2) {
              const j = (k + 2) % ring.length
              const dx = ring[j] - ring[k]
              const dz = ring[j + 1] - ring[k + 1]
              const t = Math.min(1, Math.max(0, ((x - ring[k]) * dx + (z - ring[k + 1]) * dz) / (dx * dx + dz * dz || 1)))
              clear = Math.min(clear, Math.hypot(x - ring[k] - dx * t, z - ring[k + 1] - dz * t))
            }
          }
          if (clear > room) {
            room = clear
            px = x
            pz = z
          }
        }
      }
      if (room < 0.008) return
      const text = String(floors[i])
      const size = Math.min(0.042, room * 0.85)
      const advance = size * 1.25
      Array.from(text).forEach((digit, d) => {
        const stroke = DIGITS[digit]
        if (!stroke) return
        const left = px - (advance * (text.length - 1)) / 2 - size / 2 + d * advance
        path.length = 0
        for (let k = 0; k < stroke.length; k += 2) path.push(new THREE.Vector3(left + stroke[k] * size, inkY, pz + (0.8 - stroke[k + 1]) * size))
        traced.line(path, { from: drawn + 0.18 + d * 0.02, to: drawn + 0.23 + d * 0.02, width: 0.8 })
      })
    })

    // Entrance pins, each standing just outside the wall its door is in.
    data.buildings.forEach((b, i) => {
      for (const [ex, ey] of b.entrances) {
        const x = east(ex)
        const z = south(ey)
        let best = Infinity
        let nx = 0
        let nz = 0
        for (const ring of footprints[i]) {
          for (let k = 0; k < ring.length; k += 2) {
            const j = (k + 2) % ring.length
            const dx = ring[j] - ring[k]
            const dz = ring[j + 1] - ring[k + 1]
            const length = Math.hypot(dx, dz) || 1
            const t = Math.min(1, Math.max(0, ((x - ring[k]) * dx + (z - ring[k + 1]) * dz) / (length * length)))
            const distance = Math.hypot(x - ring[k] - dx * t, z - ring[k + 1] - dz * t)
            if (distance < best) {
              best = distance
              nx = -dz / length
              nz = dx / length
            }
          }
        }
        addPin(x + nx * 0.012, GROUND, z + nz * 0.012, 0.05 + random() * 0.14, i)
      }
    })
    for (let j = spares; j < pins; j++) setPin(j, 1)
    heads.count = pins
    needles.count = pins
    heads.instanceMatrix.needsUpdate = true
    needles.instanceMatrix.needsUpdate = true

    // One panel per building, in the story's order. A panel is a point above the roof that its label hangs from.
    for (let i = 0; i < count; i++) {
      const centre = new THREE.Vector3(centreX[i], GROUND, centreZ[i])
      const panel: IslandPanel = { center: centre, up: up.clone(), halfH: -0.1, corners: [centre.clone()], develop: 0, opacity: 0 }
      world.panels.push(panel)
    }
    loaded = true
    ctx.invalidate()
  }
  fetch('/roles/cmumaps/campus.json')
    .then((response) => (response.ok ? (response.json() as Promise<Campus>) : Promise.reject(new Error(String(response.status)))))
    .then((data) => (disposed ? undefined : build(data)))
    .catch((error) => {
      failed = true
      console.warn('[roles] the CMUMaps campus failed to load', error)
      ctx.invalidate()
    })

  // Lays layer l at `s` of its way to its seat: 0 out of sight above it, 1 seated. A card grows from nothing at the
  // top of its fall, then settles down level.
  const lay = (l: number, s: number) => {
    if (!position) return
    const array = position.array as Float32Array
    const b = layerBuilding[l]
    const cx = centreX[b]
    const cz = centreZ[b]
    const fall = 1 - easeOut(s)
    const grow = smooth(ramp(s, 0, 0.3))
    const tx = layerLean[l * 2] * fall * 0.34
    const tz = layerLean[l * 2 + 1] * fall * 0.34
    for (let v = layerStart[l] * 3, end = layerStart[l + 1] * 3; v < end; v += 3) {
      const rx = (rest[v] - cx) * grow
      const rz = (rest[v + 2] - cz) * grow
      array[v] = cx + rx
      array[v + 1] = rest[v + 1] + fall * DROP + rx * tx + rz * tz
      array[v + 2] = cz + rz
    }
  }

  // Tints one building's cards, or returns them to their own colours.
  const tintBuilding = (b: number, on: boolean) => {
    if (!tints || b < 0) return
    const array = tints.array as Float32Array
    for (let v = firstVertex[b] * 3, end = firstVertex[b + 1] * 3; v < end; v += 3) {
      array[v] = baseTint[v] * (on ? HOVER[0] : 1)
      array[v + 1] = baseTint[v + 1] * (on ? HOVER[1] : 1)
      array[v + 2] = baseTint[v + 2] * (on ? HOVER[2] : 1)
    }
    tints.needsUpdate = true
  }

  // The building under the pointer: the nearest one whose footprint prism the pointer's ray enters. A building
  // still being stacked counts to the height it has reached, and a bare footprint to a single card.
  const origin = new THREE.Vector3()
  const direction = new THREE.Vector3()
  const within = (b: number, x: number, z: number) => {
    let inside = false
    const rings = footprints[b]
    for (let r = 0; r < rings.length; r++) {
      const ring = rings[r]
      for (let k = 0, j = ring.length - 2; k < ring.length; j = k, k += 2) {
        if (ring[k + 1] > z !== ring[j + 1] > z && x < ((ring[j] - ring[k]) * (z - ring[k + 1])) / (ring[j + 1] - ring[k + 1]) + ring[k]) inside = !inside
      }
    }
    return inside
  }
  const pick = (x: number, y: number) => {
    origin.setFromMatrixPosition(world.camera.matrixWorld)
    direction.set(x, y, 0.5).unproject(world.camera).sub(origin).normalize()
    let best = -1
    let nearest = Infinity
    for (let b = 0; b < count; b++) {
      const top = GROUND + Math.max(1, seated[b]) * FLOOR
      let t0 = 0
      let t1 = nearest
      for (let axis = 0; axis < 3 && t0 <= t1; axis++) {
        const o = axis === 0 ? origin.x : axis === 1 ? origin.y : origin.z
        const d = axis === 0 ? direction.x : axis === 1 ? direction.y : direction.z
        const lo = axis === 0 ? bounds[b * 4] : axis === 1 ? GROUND : bounds[b * 4 + 2]
        const hi = axis === 0 ? bounds[b * 4 + 1] : axis === 1 ? top : bounds[b * 4 + 3]
        if (Math.abs(d) < 1e-9) {
          if (o < lo || o > hi) t0 = Infinity
          continue
        }
        const a = (lo - o) / d
        const c = (hi - o) / d
        t0 = Math.max(t0, Math.min(a, c))
        t1 = Math.min(t1, Math.max(a, c))
      }
      if (t0 > t1) continue
      // The ray crosses the bounds. It meets the building where a point along that crossing is over the footprint.
      for (let k = 0; k <= 8; k++) {
        const t = t0 + ((t1 - t0) * k) / 8
        if (!within(b, origin.x + direction.x * t, origin.z + direction.z * t)) continue
        nearest = t
        best = b
        break
      }
    }
    return best
  }

  let hovered = -1
  const anchor = new THREE.Vector3()

  return world.finish((state) => {
    const { frame } = state
    if (!loaded) {
      state.ready = failed
      return
    }
    const journey = frame.mode === 'journey'
    const work = state.act('work')
    const clear = journey ? glide(state.clock, CLEAR[0], CLEAR[1]) : 0
    const cleared = journey && state.clock >= CLEAR[1]
    const dotted = ramp(work, STEP.nodes[0], STEP.nodes[1])
    const cut = ramp(work, STEP.cut[0], STEP.cut[1])
    const stacked = ramp(work, STEP.stack[0], STEP.stack[1])
    const pinned = ramp(work, STEP.pins[0], STEP.pins[1])

    // The layers: lifted off from the top down as the model clears, and laid from the ground up in the replay.
    let moved = false
    seated.fill(0)
    for (let l = 0; l < layers; l++) {
      const b = layerBuilding[l]
      const level = layerLevel[l]
      let s = 1
      if (journey) {
        const lifted = (1 - order[b]) * 0.44 + (floors[b] - 1 - level) * 0.03
        const laid = order[b] * 0.5 + level * 0.045
        s = Math.max(1 - ramp(clear, lifted, lifted + 0.3), ramp(stacked, laid, laid + 0.14))
      }
      if (s >= 0.98) seated[b] = Math.max(seated[b], level + 1)
      // The seat is stored in 32 bits, so the comparison rounds the same way.
      if (Math.fround(s) === layerSeat[l]) continue
      layerSeat[l] = s
      lay(l, s)
      moved = true
    }
    if (moved && position) position.needsUpdate = true

    // The entrance pins: pulled as the model clears, and dropped in at the replay's end.
    let pushed = false
    for (let j = spares; j < pins; j++) {
      const b = pinBuilding[j]
      const pulled = (1 - order[b]) * 0.3
      const dropped = order[b] * 0.68
      const s = journey ? Math.max(1 - ramp(clear, pulled, pulled + 0.22), ramp(pinned, dropped, dropped + 0.32)) : 1
      if (setPin(j, s)) pushed = true
    }
    if (pushed) {
      heads.instanceMatrix.needsUpdate = true
      needles.instanceMatrix.needsUpdate = true
    }

    // The inks: the nodes dot in and fade under the floors, and the pencil line draws and stays, fainter, under
    // the finished model.
    nodes.reveal(cleared ? dotted * 1.02 : 0)
    nodes.opacity(cleared ? 1 - glide(stacked, 0.1, 0.9) : 0)
    traced.reveal(cleared ? cut * 1.02 : 2)
    traced.opacity(cleared ? 1 - (1 - OUTLINE_REST) * glide(stacked, 0.3, 1) : OUTLINE_REST * (1 - clear))

    // Hover: the building under the pointer takes the accent and shows its label above its roof.
    const next = frame.pointer.inside ? pick(frame.pointer.x, frame.pointer.y) : -1
    if (next !== hovered) {
      tintBuilding(hovered, false)
      tintBuilding(next, true)
      if (hovered >= 0) {
        world.panels[hovered].opacity = 0
        world.panels[hovered].develop = 0
      }
      hovered = next
    }
    if (hovered >= 0) {
      const panel = world.panels[hovered]
      panel.center.set(centreX[hovered], GROUND + Math.max(1, seated[hovered]) * FLOOR, centreZ[hovered])
      panel.corners[0].copy(panel.center)
      // The label hangs a fixed share of the camera's distance above the roof, so it clears it at every zoom.
      panel.halfH = -0.034 * world.camera.position.distanceTo(panel.center)
      panel.opacity = 1
      panel.develop = 1
    }

    // The callout points at the university centre's roof, or at its footprint while that is bare.
    anchor.set(centreX[anchored], GROUND + seated[anchored] * FLOOR + 0.01, centreZ[anchored])
    world.anchors.set('campus', anchor)
  })
}

export default scene
