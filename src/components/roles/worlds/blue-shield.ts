/**
 * The Blue Shield world: the internship as a cyanotype audit drawing. A sheet of Prussian blue paper is pinned to a
 * maple drafting board with brass pins, and a steel rule, an eraser shield, and a red pencil rest by the board's
 * ledge. The sheet holds three figures in white ink. The first is the Android app as an exploded phone whose four
 * layers hover above the paper. The second is the replay engine: two lanes from the phone into the backend, over a
 * matrix of 220 endpoint ticks. The third is a plan of the billing and payment flows beside a register of twelve
 * risks. Findings are marked in red pencil.
 *
 * In a row the drawing is complete, and its layers spread further under the pointer. On the journey page the sheet
 * starts with only its layout set out in faint line, and the scroll plots the ink over it. The arrival rules the
 * border and the title block, plots the phone, and lifts its layers off the sheet. The work act draws the two lanes,
 * fills the matrix tick by tick with a red ring on every endpoint whose two responses matched, and carries the key
 * from the phone's board into the backend. The last act plots the billing and payment screens in order and strikes
 * the twelve risk marks through. Every stroke has a time on the journey clock, so the drawing stands still whenever
 * the scroll does.
 */
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { Ink, StrokeOptions } from '../worldkit/ink'
import { glide, lerp, mulberry32, ramp, smooth } from '../worldkit/math'
import type { Shot } from '../worldkit/rig'
import { FONT } from '../worldkit/text'
import { createWorld } from '../worldkit/world'
import type { IslandFactory } from '../types'

/** A point on the sheet: u across from its centre, v up from its centre. */
type P2 = readonly [number, number]
type Put = (points: readonly P2[], options?: StrokeOptions) => void

/** The sheet: its size, where its centre lies on the board, and the height of its face above the board. */
const SHEET = { w: 4, h: 2.8, z: -0.12, top: 0.006 }
/**
 * Ink lies this far above the paper. A stroke is a ribbon that faces the camera, so the half of a wide stroke nearer
 * the camera would dip under a sloping sheet if the ink lay any closer to it.
 */
const INK_Y = SHEET.top + 0.006
/** A sheet point in world space, `h` above the paper. */
const at = (u: number, v: number, h = 0) => new THREE.Vector3(u, INK_Y + h, SHEET.z - v)
const flat = (points: readonly P2[]) => points.map(([u, v]) => at(u, v))
const aim = (u: number, v: number, h = 0): [number, number, number] => [u, INK_Y + h, SHEET.z - v]

const WHITE = '#e9f1ff'
const RED = '#ff705a'
/** Stroke weights, as multiples of an ink's width. */
const HEAVY = 1.8
const FINE = 0.56
const HAIR = 0.36
/** The trim line's and the frame's distance from the sheet's edge. */
const TRIM = 0.05
const FRAME = 0.14
/** The direction to the key lamp, and how far it throws a shadow across the paper per unit of height. */
const KEY_FROM: [number, number, number] = [-0.35, 1, -0.25]
const SUN: P2 = [-KEY_FROM[0] / KEY_FROM[1], -KEY_FROM[2] / KEY_FROM[1]]

/** The phone's four layers: where each lies on the sheet, and how far it hovers above the paper once lifted. */
const LAYERS = [
  { name: 'BODY', u: -0.95, v: 0.3, h: 0.04 },
  { name: 'BOARD', u: -1.15, v: 0.38, h: 0.115 },
  { name: 'SCREEN', u: -1.35, v: 0.46, h: 0.19 },
  { name: 'GLASS', u: -1.55, v: 0.54, h: 0.27 },
] as const
/** The phone is drawn 0.5 wide and 1 tall around each layer's centre, then set on the sheet at this scale. */
const PHONE_SCALE = 0.82
const onLayer = (k: number, x: number, y: number): P2 => [LAYERS[k].u + x * PHONE_SCALE, LAYERS[k].v + y * PHONE_SCALE]
/** Each layer's corners, which the explosion lines join from one layer to the next. */
const CORNERS: readonly (readonly P2[])[] = [
  [[-0.229, -0.479], [0.229, -0.479], [0.229, 0.479], [-0.229, 0.479]],
  [[-0.21, -0.42], [0.21, -0.42], [0.21, 0.44], [-0.21, 0.44]],
  [[-0.215, -0.465], [0.215, -0.465], [0.215, 0.465], [-0.215, 0.465]],
  [[-0.229, -0.479], [0.229, -0.479], [0.229, 0.479], [-0.229, 0.479]],
]
/** The journey clock times between which the layers rise off the sheet. */
const LIFT: P2 = [0.46, 0.62]

/** The replay lanes: the node they leave, their two heights, and the token tag each passes through. */
const NODE: P2 = [-0.6, 0.92]
const LANES: P2 = [1.0, 0.84]
const TAG = { u: 0.82, w: 0.22, h: 0.076 }
const API = { u0: 1.24, u1: 1.7, v0: 0.74, v1: 1.06 }
const VAULT = { u0: 1.24, u1: 1.7, v0: 0.08, v1: 0.56 }
/** The endpoint matrix: 22 by 10 cells, one per endpoint. */
const MATRIX = { u0: -0.5, v1: 0.645, du: 0.066, dv: 0.06, cols: 22, rows: 10 }
const cell = (col: number, row: number): P2 => [MATRIX.u0 + (col + 0.5) * MATRIX.du, MATRIX.v1 - (row + 0.5) * MATRIX.dv]
/**
 * The clock times between which the matrix fills, and how many endpoints carry a red ring. The count is a scattering
 * for the drawing. The role's facts give no number of flawed endpoints, so the sheet never letters one.
 */
const FILL: P2 = [1.25, 1.58]
const RINGED = 17
/** The key's seat on the phone's board, its seat in the backend, and the clock times of its flight. */
const KEY_SEAT: P2 = onLayer(1, 0.135, -0.04)
const KEY_HOME: P2 = [(VAULT.u0 + VAULT.u1) / 2, 0.28]
const FLIGHT: P2 = [1.65, 1.81]

/** The billing and payment plan: five screens in a row. */
const SCREEN = { w: 0.28, h: 0.54, v: -0.73, u0: -1.6, step: 0.47 }
/** The risk register above the title block: twelve marks in two rows, and the clock time of each strike. */
const REGISTER = { u0: 0.66, u1: SHEET.w / 2 - FRAME, v0: -0.76, v1: -0.26, rule: -0.36 }
const TITLE = { u0: 0.66, u1: SHEET.w / 2 - FRAME, v0: -SHEET.h / 2 + FRAME, v1: -0.76 }
const RISKS = 12
const risk = (i: number): P2 => [REGISTER.u0 + 0.1 + (i % 6) * 0.2, i < 6 ? -0.46 : -0.66]
const struck = (i: number) => 2.58 + i * 0.027

/**
 * The row's shot, then the journey's: the whole sheet, the phone, the lanes, the matrix, a step back to watch the key
 * leave, the backend, the billing plan, and the risk register over the title block.
 */
const HOME: Shot = { at: [0.04, 0, 0.32], span: [5.8, 4.2], yaw: 0.3, pitch: 0.93, pool: 2.6 }
const KNOTS = [
  { t: 0, shot: HOME },
  { t: 0.22, shot: { at: [-0.1, 0, -0.04], span: [4.4, 2.9], yaw: 0.14, pitch: 1.1, pool: 2.6 } },
  { t: 0.62, shot: { at: aim(-1.24, 0.4, 0.12), span: [1.62, 1.46], yaw: 0.24, pitch: 0.98, pool: 1.6 } },
  { t: 0.8, shot: { at: aim(-1.2, 0.4, 0.12), span: [1.56, 1.42], yaw: 0.17, pitch: 1.02, pool: 1.6 } },
  { t: 1.1, shot: { at: aim(0.36, 0.62), span: [2.5, 1.15], yaw: 0.1, pitch: 1.12, pool: 2 } },
  { t: 1.45, shot: { at: aim(0.3, 0.38), span: [1.95, 1.05], yaw: 0.04, pitch: 1.2, pool: 1.8 } },
  { t: 1.63, shot: { at: aim(-0.08, 0.42), span: [2.3, 1.2], yaw: 0.08, pitch: 1.16, pool: 2 } },
  { t: 1.84, shot: { at: aim(1.28, 0.52), span: [1.55, 1.4], yaw: -0.1, pitch: 1.1, pool: 1.5 } },
  { t: 2.14, shot: { at: aim(-0.66, -0.72), span: [2.55, 1.2], yaw: 0.1, pitch: 1.15, pool: 2 } },
  { t: 2.46, shot: { at: aim(-0.52, -0.72), span: [2.4, 1.15], yaw: 0.04, pitch: 1.18, pool: 2 } },
  { t: 2.66, shot: { at: aim(1.22, -0.74), span: [1.5, 1.25], yaw: -0.1, pitch: 1.1, pool: 1.5 } },
  { t: 3, shot: { at: aim(1.2, -0.76), span: [1.42, 1.18], yaw: -0.16, pitch: 1.06, pool: 1.5 } },
] as const

const box = (u0: number, v0: number, u1: number, v1: number): P2[] => [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]
const ring = (u: number, v: number, r: number, steps = 16): P2[] => Array.from({ length: steps }, (_, i) => [u + Math.cos((i / steps) * Math.PI * 2) * r, v + Math.sin((i / steps) * Math.PI * 2) * r] as const)
/** A rectangle w by h centred on (u, v) with corners of radius r. */
const pill = (u: number, v: number, w: number, h: number, r: number, steps = 5): P2[] => {
  const points: P2[] = []
  const centres: [number, number, number][] = [[u + w / 2 - r, v + h / 2 - r, 0], [u - w / 2 + r, v + h / 2 - r, 0.5], [u - w / 2 + r, v - h / 2 + r, 1], [u + w / 2 - r, v - h / 2 + r, 1.5]]
  for (const [cu, cv, turn] of centres) {
    for (let i = 0; i <= steps; i++) {
      const a = (turn + (i / steps) * 0.5) * Math.PI
      points.push([cu + Math.cos(a) * r, cv + Math.sin(a) * r])
    }
  }
  return points
}
/** Cuts a path into dashes `on` long with gaps of `off` between them. */
const dash = (points: readonly P2[], on: number, off: number, closed = false): P2[][] => {
  const path = closed ? [...points, points[0]] : points
  const dashes: P2[][] = []
  let run: P2[] = [path[0]]
  let drawing = true
  let left = on
  for (let i = 1; i < path.length; i++) {
    let from = path[i - 1]
    const to = path[i]
    let length = Math.hypot(to[0] - from[0], to[1] - from[1])
    while (length > left) {
      const t = left / length
      const cut: P2 = [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t]
      if (drawing) dashes.push([...run, cut])
      run = [cut]
      drawing = !drawing
      length -= left
      from = cut
      left = drawing ? on : off
    }
    left -= length
    if (drawing) run.push(to)
  }
  if (drawing && run.length > 1) dashes.push(run)
  return dashes
}
/** Parallel lines at 45 degrees across a rectangle, `step` apart. */
const hatch = (u0: number, v0: number, u1: number, v1: number, step: number): P2[][] => {
  const lines: P2[][] = []
  const height = v1 - v0
  for (let c = u0 - height + step; c < u1; c += step) {
    const a = Math.max(u0, c)
    const b = Math.min(u1, c + height)
    lines.push([[a, v0 + (a - c)], [b, v0 + (b - c)]])
  }
  return lines
}
/** An open arrowhead at `tip`, pointing along (du, dv). */
const arrow = (tip: P2, du: number, dv: number, size = 0.035): P2[] => [
  [tip[0] - du * size - dv * size * 0.45, tip[1] - dv * size + du * size * 0.45],
  tip,
  [tip[0] - du * size + dv * size * 0.45, tip[1] - dv * size - du * size * 0.45],
]

/**
 * Appends the strokes `build` adds to `ink`, drawn one after another at one pen speed between the clock times t0
 * and t1.
 */
function plot(ink: Ink, t0: number, t1: number, build: (add: (points: THREE.Vector3[], options?: StrokeOptions) => void) => void) {
  const strokes: { points: THREE.Vector3[]; options: StrokeOptions; length: number }[] = []
  build((points, options = {}) => {
    let length = 0
    for (let i = 1; i < points.length; i++) length += points[i].distanceTo(points[i - 1])
    if (options.closed) length += points[0].distanceTo(points[points.length - 1])
    strokes.push({ points, options, length: Math.max(length, 0.03) })
  })
  const total = strokes.reduce((sum, stroke) => sum + stroke.length, 0)
  let walked = 0
  for (const stroke of strokes) {
    const from = t0 + ((t1 - t0) * walked) / total
    walked += stroke.length
    ink.line(stroke.points, { ...stroke.options, from, to: t0 + ((t1 - t0) * walked) / total })
  }
}

/** The phone's layers as line work, each around its own centre: 0.5 wide and 1 tall. */
const PHONE: readonly ((put: Put) => void)[] = [
  // The body: the case and its wall, the camera island, the side keys, the port, and the speaker holes.
  (put) => {
    put(pill(0, 0, 0.5, 1, 0.07), { closed: true, width: HEAVY })
    put(pill(0, 0, 0.452, 0.952, 0.05), { closed: true, width: FINE })
    put(pill(0.115, 0.33, 0.17, 0.215, 0.04), { closed: true })
    for (const y of [0.378, 0.288]) {
      put(ring(0.115, y, 0.034), { closed: true })
      put(ring(0.115, y, 0.014, 10), { closed: true, width: FINE })
    }
    put(box(0.25, 0.04, 0.264, 0.17), { closed: true, width: FINE })
    put(box(0.25, -0.09, 0.264, -0.02), { closed: true, width: FINE })
    put(pill(0, -0.452, 0.085, 0.022, 0.01, 3), { closed: true, width: FINE })
    for (let i = 0; i < 4; i++) put(ring(0.09 + i * 0.025, -0.452, 0.006, 6), { closed: true, width: FINE })
    for (const y of [-0.39, 0.42]) put([[-0.25, y], [-0.226, y]], { width: FINE })
  },
  // The board: the circuit board's outline, the battery, the chips, and the dashed seat the key leaves behind.
  (put) => {
    put([[-0.21, 0.44], [0.21, 0.44], [0.21, -0.42], [0.06, -0.42], [0.06, 0.2], [-0.21, 0.2]], { closed: true })
    put(pill(-0.085, -0.13, 0.25, 0.58, 0.02, 3), { closed: true })
    for (const line of hatch(-0.2, -0.41, 0.03, 0.15, 0.062)) put(line, { width: HAIR, alpha: 0.7 })
    put(box(-0.17, 0.27, -0.05, 0.39), { closed: true })
    put(box(-0.145, 0.295, -0.075, 0.365), { closed: true, width: FINE })
    for (let i = 0; i < 5; i++) {
      put([[-0.158 + i * 0.024, 0.39], [-0.158 + i * 0.024, 0.408]], { width: FINE })
      put([[-0.158 + i * 0.024, 0.27], [-0.158 + i * 0.024, 0.252]], { width: FINE })
    }
    put(box(0, 0.3, 0.09, 0.385), { closed: true, width: FINE })
    put(box(0.12, 0.33, 0.185, 0.395), { closed: true, width: FINE })
    put(box(0.09, -0.4, 0.185, -0.34), { closed: true, width: FINE })
    for (const [x, y] of [[-0.185, 0.415], [0.185, 0.415], [0.185, -0.3]] as const) put(ring(x, y, 0.011, 8), { closed: true, width: FINE })
    for (const piece of dash(pill(0.135, -0.04, 0.12, 0.36, 0.03, 3), 0.026, 0.02, true)) put(piece, { width: FINE, alpha: 0.8 })
  },
  // The screen: the display panel, its flex tail, and the app's interface as a wireframe.
  (put) => {
    put(pill(0, 0, 0.46, 0.96, 0.05), { closed: true })
    put(box(-0.205, -0.455, 0.205, 0.455), { closed: true, width: FINE })
    put([[-0.205, 0.405], [0.205, 0.405]], { width: FINE })
    put([[-0.17, 0.345], [0.02, 0.345]], { width: HEAVY })
    put(pill(0, 0.18, 0.35, 0.2, 0.025, 3), { closed: true })
    put([[-0.14, 0.215], [0.06, 0.215]], { width: FINE })
    put([[-0.14, 0.165], [0, 0.165]], { width: FINE })
    for (let i = 0; i < 3; i++) {
      const y = -i * 0.1
      put(box(-0.17, y - 0.03, -0.11, y + 0.03), { closed: true, width: FINE })
      put([[-0.08, y + 0.013], [0.15, y + 0.013]], { width: FINE })
      put([[-0.08, y - 0.016], [0.05, y - 0.016]], { width: HAIR })
    }
    put([[-0.205, -0.37], [0.205, -0.37]], { width: FINE })
    for (let i = 0; i < 4; i++) put(ring(-0.135 + i * 0.09, -0.412, 0.016, 10), { closed: true, width: FINE })
    put([[0.08, -0.48], [0.08, -0.535], [0.17, -0.535], [0.17, -0.48]], { width: FINE })
  },
  // The glass: its edge, its bevel, the camera's hole, and the short diagonals that mark a pane.
  (put) => {
    put(pill(0, 0, 0.5, 1, 0.07), { closed: true, width: HEAVY })
    put(pill(0, 0, 0.474, 0.974, 0.058), { closed: true, width: HAIR })
    put(ring(0, 0.445, 0.014, 10), { closed: true, width: FINE })
    for (let i = 0; i < 3; i++) put([[-0.14 + i * 0.04, 0.16], [-0.06 + i * 0.04, 0.26 - i * 0.012]], { width: FINE })
    for (let i = 0; i < 2; i++) put([[0.06 + i * 0.04, -0.26], [0.13 + i * 0.04, -0.17]], { width: FINE })
  },
]

/** The five screens of the billing and payment plan, each around its own centre. */
const FLOW: readonly ((put: Put) => void)[] = [
  // A list of bills: a heading, the amount due, and three rows.
  (put) => {
    put([[-0.1, 0.17], [0.02, 0.17]], { width: HEAVY })
    put(pill(0, 0.075, 0.21, 0.1, 0.016, 2), { closed: true })
    put([[-0.07, 0.075], [0.03, 0.075]], { width: HEAVY })
    for (let i = 0; i < 3; i++) {
      put([[-0.1, -0.04 - i * 0.07], [0.1, -0.04 - i * 0.07]], { width: FINE })
      put([[-0.1, -0.066 - i * 0.07], [0, -0.066 - i * 0.07]], { width: HAIR })
    }
  },
  // One bill: a statement with a folded corner, and a button.
  (put) => {
    put([[-0.1, 0.17], [-0.01, 0.17]], { width: HEAVY })
    put([[-0.085, 0.12], [0.05, 0.12], [0.085, 0.085], [0.085, -0.1], [-0.085, -0.1]], { closed: true })
    put([[0.05, 0.12], [0.05, 0.085], [0.085, 0.085]], { width: FINE })
    for (let i = 0; i < 4; i++) put([[-0.055, 0.06 - i * 0.04], [i === 3 ? 0.01 : 0.055, 0.06 - i * 0.04]], { width: FINE })
    put(pill(0, -0.175, 0.2, 0.06, 0.03, 3), { closed: true })
  },
  // Choosing how to pay: a card and two options, the first selected.
  (put) => {
    put([[-0.1, 0.17], [0.03, 0.17]], { width: HEAVY })
    put(pill(0, 0.065, 0.2, 0.125, 0.018, 2), { closed: true })
    put([[-0.1, 0.09], [0.1, 0.09]], { width: FINE })
    put(box(-0.075, 0.025, -0.04, 0.05), { closed: true, width: FINE })
    for (let i = 0; i < 2; i++) {
      put(ring(-0.085, -0.06 - i * 0.075, 0.016, 10), { closed: true, width: FINE })
      put([[-0.05, -0.06 - i * 0.075], [0.09, -0.06 - i * 0.075]], { width: FINE })
    }
    put(ring(-0.085, -0.06, 0.005, 6), { closed: true })
  },
  // Checking the payment: three lines of a summary, a total under a rule, and the button that sends it.
  (put) => {
    put([[-0.1, 0.17], [0, 0.17]], { width: HEAVY })
    for (let i = 0; i < 3; i++) {
      put([[-0.1, 0.1 - i * 0.05], [-0.02, 0.1 - i * 0.05]], { width: FINE })
      put([[0.05, 0.1 - i * 0.05], [0.1, 0.1 - i * 0.05]], { width: FINE })
    }
    put([[-0.1, -0.045], [0.1, -0.045]], { width: FINE })
    put([[0.02, -0.085], [0.1, -0.085]], { width: HEAVY })
    put(pill(0, -0.175, 0.2, 0.06, 0.03, 3), { closed: true })
    for (const line of hatch(-0.08, -0.2, 0.08, -0.15, 0.03)) put(line, { width: HAIR })
  },
  // Paid: a check in a ring over two short lines.
  (put) => {
    put(ring(0, 0.06, 0.075, 24), { closed: true })
    put([[-0.034, 0.058], [-0.008, 0.03], [0.04, 0.092]], { width: HEAVY })
    put([[-0.07, -0.07], [0.07, -0.07]], { width: FINE })
    put([[-0.045, -0.105], [0.045, -0.105]], { width: HAIR })
  },
]

/** The key as line work around its own centre, bow up: 0.3 long. */
const KEY: (put: Put) => void = (put) => {
  put(ring(0, 0.095, 0.052, 18), { closed: true, width: HEAVY })
  put(ring(0, 0.095, 0.02, 10), { closed: true, width: FINE })
  put([[0, 0.043], [0, -0.15]], { width: HEAVY })
  put([[0, -0.085], [0.04, -0.085], [0.04, -0.108], [0, -0.108]], { width: HEAVY })
  put([[0, -0.128], [0.05, -0.128], [0.05, -0.15], [0, -0.15]], { width: HEAVY })
}

const scene: IslandFactory = (ctx) => {
  const world = createWorld(ctx, {
    look: {
      keyFrom: KEY_FROM, key: '#fff3e0', keyPower: 1,
      sky: '#d5def0', ground: '#7d8496', fillPower: 0.42,
      boxFrom: [0.55, 0.75, 0.45], box: '#e2ebff', boxPower: 0.55, room: 1.5,
      backdrop: '#000000', fog: [14, 44], ao: [-0.14, 0.13, 0.4], poolDim: 0.94,
    },
    home: HOME,
    knots: KNOTS,
    atlas: [2048, 512],
  })
  const { atlas } = world
  const random = mulberry32(1876)

  const maple = world.surface({ color: '#cfb487', tone: '#ad8d5c', pattern: 'wood', scale: 1.1, roughness: 0.55, coat: 0.12, bump: 0.35 })
  const mapleEnd = world.surface({ color: '#c6aa7b', tone: '#a38353', pattern: 'wood', scale: 1.1, grain: 2, roughness: 0.55, coat: 0.12, bump: 0.35 })
  const paper = world.surface({ color: '#0d3274', tone: '#13408a', pattern: 'paper', scale: 1.4, roughness: 0.92, bump: 0.25 })
  const brass = world.surface({ color: '#caa04a', roughness: 0.22, metalness: 1 })
  const steel = world.surface({ color: '#b4bac4', pattern: 'brushed', scale: 2.5, roughness: 0.34, metalness: 1, bump: 0.12 })
  const etched = world.surface({ color: '#000000', map: atlas.texture, mapMode: 'decal', ink: '#1d2129', roughness: 0.6, decal: true })

  // The drafting board: a maple panel between two end cleats, with a pencil ledge along its near edge.
  const panel = world.box(4.28, 0.14, 3.52, maple, 0.012)
  panel.position.set(0, -0.07, 0.02)
  const ledge = world.box(4.6, 0.05, 0.07, maple, 0.012)
  ledge.position.set(0, 0.025, 1.745)
  world.scene.add(panel, ledge)
  for (const side of [-1, 1]) {
    const cleat = world.box(0.16, 0.14, 3.52, mapleEnd, 0.012)
    cleat.position.set(side * 2.22, -0.07, 0.02)
    world.scene.add(cleat)
  }

  // The sheet, and a brass pin through each corner.
  const sheet = world.box(SHEET.w, SHEET.top, SHEET.h, paper, 0.001)
  sheet.position.set(0, SHEET.top / 2, SHEET.z)
  world.scene.add(sheet)
  const pins = world.instances(new THREE.SphereGeometry(0.034, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.42, 1), brass, 4)
  const pose = new THREE.Object3D()
  for (let i = 0; i < 4; i++) {
    pose.position.set((i % 2 ? 1 : -1) * (SHEET.w / 2 - 0.075), SHEET.top, SHEET.z + (i < 2 ? -1 : 1) * (SHEET.h / 2 - 0.075))
    pose.updateMatrix()
    pins.setMatrixAt(i, pose.matrix)
  }
  world.scene.add(pins)

  // The steel rule on the board below the sheet, its scale etched in centimetres.
  const RULE = { length: 1.7, width: 0.13, cm: 28 }
  const scale = atlas.draw(1020, 78, (g, w) => {
    g.fillStyle = '#fff'
    const cm = (w - 24) / RULE.cm
    for (let i = 0; i <= RULE.cm * 5; i++) {
      const long = i % 5 === 0
      g.fillRect(12 + (i * cm) / 5 - (long ? 1.2 : 0.8), 0, long ? 2.4 : 1.6, long ? 30 : 17)
    }
    g.font = `500 20px ${FONT.mono}`
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    for (let i = 1; i < RULE.cm; i++) g.fillText(String(i), 12 + i * cm, 47)
  })
  const rule = new THREE.Group()
  rule.position.set(-1.08, 0, 1.5)
  rule.rotation.y = 0.035
  const blade = world.box(RULE.length, 0.008, RULE.width, steel, 0.002)
  blade.position.y = 0.004
  const graduations = world.bare(world.mesh(atlas.plane(scale, RULE.length).rotateX(-Math.PI / 2), etched))
  graduations.position.y = 0.0085
  rule.add(blade, graduations)
  world.scene.add(rule)

  // The eraser shield: a thin steel plate cut with slots, circles, and a triangle.
  const plate = new THREE.Shape(pill(0, 0, 0.46, 0.28, 0.03, 4).map(([x, y]) => new THREE.Vector2(x, y)))
  const cut = (points: readonly P2[]) => plate.holes.push(new THREE.Path(points.map(([x, y]) => new THREE.Vector2(x, y))))
  cut(pill(-0.1, 0.085, 0.2, 0.022, 0.011, 4))
  cut(pill(-0.12, 0.035, 0.12, 0.034, 0.006, 2))
  cut(ring(-0.165, -0.055, 0.034, 18))
  cut(ring(-0.085, -0.07, 0.019, 14))
  cut(ring(-0.035, -0.08, 0.011, 10))
  cut(pill(0.075, 0.05, 0.03, 0.12, 0.015, 4))
  cut(pill(0.13, 0.05, 0.016, 0.12, 0.008, 3))
  cut([[0.015, -0.1], [0.105, -0.1], [0.015, -0.035]])
  cut(pill(0.165, -0.065, 0.07, 0.062, 0.008, 2))
  const shield = world.mesh(new THREE.ExtrudeGeometry(plate, { depth: 0.004, bevelEnabled: false }).rotateX(-Math.PI / 2), world.surface({ color: '#c2c8d0', pattern: 'brushed', scale: 4, grain: 0, roughness: 0.3, metalness: 1, bump: 0.1 }))
  shield.position.set(0.3, 0.0004, 1.5)
  shield.rotation.y = -0.16
  world.scene.add(shield)

  // The red pencil, its point resting on the sheet's margin under the title block.
  const pencil = new THREE.Group()
  const lacquer = world.surface({ color: '#c3271d', roughness: 0.3, coat: 0.6 })
  const part = (geometry: THREE.BufferGeometry, material: THREE.Material, x: number) => {
    const mesh = world.mesh(geometry.rotateZ(Math.PI / 2), material)
    mesh.position.x = x
    pencil.add(mesh)
  }
  const hex = (length: number) => {
    const geometry = new THREE.CylinderGeometry(0.021, 0.021, length, 6).toNonIndexed()
    geometry.computeVertexNormals()
    return geometry
  }
  part(new THREE.ConeGeometry(0.0065, 0.035, 14), world.surface({ color: '#d4402f', roughness: 0.8 }), 0.0175)
  part(new THREE.CylinderGeometry(0.0065, 0.0205, 0.085, 24), world.surface({ color: '#dcbf93', tone: '#c19f6c', pattern: 'wood', scale: 9, roughness: 0.7 }), 0.0775)
  part(hex(0.74), lacquer, 0.49)
  part(new THREE.CylinderGeometry(0.0216, 0.0216, 0.02, 24), brass, 0.87)
  part(hex(0.07), world.surface({ color: '#efe7d2', roughness: 0.35, coat: 0.5 }), 0.915)
  pencil.position.set(1.02, SHEET.top + 0.0184, 1.225)
  pencil.rotation.y = -Math.atan2(0.36, 0.92)
  world.scene.add(pencil)

  // Contact shadows: a soft dark line on the board beside the sheet and each instrument, on the side away from the
  // lamp. The shadow map cannot hold a shadow this thin at a row's distance.
  const contact = world.ink({ capacity: 200, color: '#24170a', width: 0.007, halo: 2, opacity: 0.42 })
  contact.mesh.renderOrder = 0
  const BOARD_Y = 0.0035
  /** A point of `object`'s own ground plane, moved the way a shadow falls from `height` and set down at y. */
  const fallen = (object: THREE.Object3D, x: number, z: number, height: number, y = BOARD_Y) => {
    const point = new THREE.Vector3(x, 0, z).applyMatrix4(object.matrixWorld)
    return point.set(point.x + SUN[0] * height + 0.002, y, point.z + SUN[1] * height + 0.002)
  }
  const cast = (object: THREE.Object3D, points: readonly P2[], height: number) => contact.line(points.map(([x, z]) => fallen(object, x, z, height)), { closed: true })
  for (const object of [sheet, rule, shield, pencil]) object.updateMatrixWorld()
  cast(sheet, box(-SHEET.w / 2, -SHEET.h / 2, SHEET.w / 2, SHEET.h / 2), SHEET.top)
  cast(rule, box(-RULE.length / 2, -RULE.width / 2, RULE.length / 2, RULE.width / 2), 0.008)
  cast(shield, plate.getPoints().map((p) => [p.x, -p.y] as const), 0.0044)
  for (const hole of plate.holes) cast(shield, hole.getPoints().map((p) => [p.x, -p.y] as const), 0.0044)
  // The pencil's point lies over the sheet and the rest of it over the board, so its shadow is laid in two runs.
  contact.line([fallen(pencil, 0.03, 0.014, 0.02, INK_Y), fallen(pencil, 0.15, 0.014, 0.02, INK_Y)], { width: 2.2 })
  contact.line([fallen(pencil, 0.15, 0.014, 0.02), fallen(pencil, 0.95, 0.014, 0.02)], { width: 2.2 })

  // Inks. Every white line on the paper is one ink, the red pencil another, and the faint printed grid a third.
  const crisp = (ink: Ink) => {
    (ink.mesh.material as THREE.ShaderMaterial).uniforms.uSoft.value = 0.004
    return ink
  }
  const grid = world.ink({ capacity: 64, color: '#9cc0f4', width: 0.004, opacity: 0.15 })
  grid.mesh.renderOrder = 1
  const line = crisp(world.ink({ capacity: 1200, color: WHITE, width: 0.0065, chalk: 0.32, grit: 240 }))
  line.mesh.renderOrder = 4
  const red = crisp(world.ink({ capacity: 420, color: RED, width: 0.0085, chalk: 0.85, grit: 120 }))
  red.mesh.renderOrder = 6
  const INNER = { u: SHEET.w / 2 - FRAME, v: SHEET.h / 2 - FRAME }
  for (let i = 1; i < 31; i++) grid.line(flat([[-INNER.u + i * 0.12, -INNER.v], [-INNER.u + i * 0.12, INNER.v]]), { alpha: i % 5 ? 0.55 : 1 })
  for (let i = 1; i < 21; i++) grid.line(flat([[-INNER.u, -INNER.v + i * 0.12], [INNER.u, -INNER.v + i * 0.12]]), { alpha: i % 5 ? 0.55 : 1 })
  // The sheet was stored folded in eight. Each fold left a pale line where the blue wore off, with a darker line
  // beside it where the paper dips.
  const crease = world.ink({ capacity: 8, color: '#86aee8', width: 0.0035, halo: 2.4, opacity: 0.26 })
  crease.mesh.renderOrder = 1
  const edge = { u: SHEET.w / 2 - 0.004, v: SHEET.h / 2 - 0.004 }
  for (const u of [-1, 0, 1]) {
    crease.line(flat([[u, -edge.v], [u, edge.v]]))
    crease.line(flat([[u + 0.008, -edge.v], [u + 0.008, edge.v]]), { color: '#051c47' })
  }
  crease.line(flat([[-edge.u, 0], [edge.u, 0]]))
  crease.line(flat([[-edge.u, -0.008], [edge.u, -0.008]]), { color: '#051c47' })
  // The layout: each figure's outline set out in hard pencil before any ink. The white ink plots over it. The
  // phone's footprints have an ink of their own, which fades once the layers leave the paper.
  const layout = world.ink({ capacity: 280, color: '#bcd3f8', width: 0.0042, opacity: 0.34 })
  layout.mesh.renderOrder = 1
  const footprints = world.ink({ capacity: 100, color: '#bcd3f8', width: 0.0042, opacity: 0.34 })
  footprints.mesh.renderOrder = 1
  for (let k = 0; k < LAYERS.length; k++) footprints.line(flat(pill(0, 0, 0.5, 1, 0.07).map(([x, y]) => onLayer(k, x, y))), { closed: true })
  layout.line(flat(box(-INNER.u, INNER.v, INNER.u, -INNER.v)), { closed: true })
  layout.line(flat(box(TITLE.u0, TITLE.v0, TITLE.u1, REGISTER.v1)), { closed: true })
  layout.line(flat([[TITLE.u0, TITLE.v1], [TITLE.u1, TITLE.v1]]))
  layout.line(flat(ring(NODE[0], NODE[1], 0.028, 14)), { closed: true })
  for (const v of LANES) layout.line(flat([[NODE[0] + 0.08, v], [API.u0, v]]))
  layout.line(flat(pill(1.47, 0.6, 0.66, 1.2, 0.04, 3)), { closed: true })
  layout.line(flat(box(API.u0, API.v0, API.u1, API.v1)), { closed: true })
  layout.line(flat(box(VAULT.u0, VAULT.v0, VAULT.u1, VAULT.v1)), { closed: true })
  layout.line(flat(box(MATRIX.u0, MATRIX.v1, MATRIX.u0 + MATRIX.cols * MATRIX.du, MATRIX.v1 - MATRIX.rows * MATRIX.dv)), { closed: true })
  for (let i = 0; i < 5; i++) layout.line(flat(pill(SCREEN.u0 + i * SCREEN.step, SCREEN.v, SCREEN.w, SCREEN.h, 0.035, 4)), { closed: true })

  // Lettering. Each print is one mesh of decal quads that fades in between two clock times.
  interface Print { quads: THREE.BufferGeometry[]; material: THREE.ShaderMaterial; from: number; to: number; parent: THREE.Object3D; order: number; mesh: THREE.Mesh | null }
  const prints: Print[] = []
  const print = (from: number, to: number, color = WHITE, parent: THREE.Object3D = world.scene, order = 5): Print => {
    const material = world.studio.surface({ color: '#000000', map: atlas.texture, mapMode: 'decal', ink: color, style: 'flat', decal: true })
    const made: Print = { quads: [], material, from, to, parent, order, mesh: null }
    prints.push(made)
    return made
  }
  /** Canvas pixels per world unit of lettering, and the space between capitals as a share of the type size. */
  const DENSITY = 720
  const TRACK = 0.1
  /** Letters one line of drafting capitals `cap` tall on the sheet, anchored at (u, v). */
  const letter = (onto: Print, text: string, u: number, v: number, cap: number, align: 'left' | 'centre' | 'right' = 'left') => {
    const size = (cap / 0.73) * DENSITY
    const step = size * (0.6 + TRACK)
    const pad = size * 0.3
    const w = Math.ceil(step * text.length + pad * 2)
    const region = atlas.draw(w, Math.ceil(size * 1.25), (g, _w, h) => {
      g.fillStyle = '#fff'
      g.font = `500 ${size}px ${FONT.mono}`
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      Array.from(text).forEach((c, i) => g.fillText(c, pad + step * (i + 0.5), h / 2 + size * 0.04))
    })
    const width = w / DENSITY
    const inset = pad / DENSITY
    const centre = align === 'left' ? u + width / 2 - inset : align === 'right' ? u - width / 2 + inset : u
    onto.quads.push(atlas.plane(region, width).rotateX(-Math.PI / 2).translate(centre, INK_Y + 0.0006, SHEET.z - v))
    return width - inset * 2
  }
  /** A figure's caption: its number, its title, and a rule under both. */
  const caption = (number: number, title: string, u: number, v: number, from: number) => {
    const onto = print(from, from + 0.07)
    const head = letter(onto, `FIG. ${number}`, u, v, 0.04)
    const tail = letter(onto, title, u + head + 0.06, v, 0.03)
    plot(line, from, from + 0.05, (add) => add(flat([[u, v - 0.045], [u + head + 0.06 + tail, v - 0.045]]), { width: FINE }))
  }

  // The border: a heavy frame, a trim line, zone ticks between them, and a register target on each side.
  const ZONES = { across: 8, up: 6 }
  plot(line, 0.008, 0.12, (add) => add(flat(box(-INNER.u, INNER.v, INNER.u, -INNER.v)), { closed: true, width: HEAVY }))
  plot(line, 0.03, 0.14, (add) => add(flat(box(-SHEET.w / 2 + TRIM, SHEET.h / 2 - TRIM, SHEET.w / 2 - TRIM, -SHEET.h / 2 + TRIM)), { closed: true, width: FINE }))
  plot(line, 0.09, 0.17, (add) => {
    const margin = (TRIM + FRAME) / 2
    for (const side of [1, -1]) {
      const v = side * (SHEET.h / 2 - margin)
      for (let i = 1; i < ZONES.across; i++) {
        const u = -INNER.u + (i * INNER.u * 2) / ZONES.across
        if (i * 2 !== ZONES.across) add(flat([[u, side * (SHEET.h / 2 - TRIM)], [u, side * INNER.v]]), { width: FINE })
      }
      add(flat(ring(0, v, 0.026, 14)), { closed: true, width: FINE })
      add(flat([[-0.05, v], [0.05, v]]), { width: HAIR })
      add(flat([[0, v - 0.045], [0, v + 0.045]]), { width: HAIR })
    }
    for (const side of [-1, 1]) {
      const u = side * (SHEET.w / 2 - margin)
      for (let j = 1; j < ZONES.up; j++) {
        const v = INNER.v - (j * INNER.v * 2) / ZONES.up
        if (j * 2 !== ZONES.up) add(flat([[side * (SHEET.w / 2 - TRIM), v], [side * INNER.u, v]]), { width: FINE })
      }
      add(flat(ring(u, 0, 0.026, 14)), { closed: true, width: FINE })
      add(flat([[u, -0.05], [u, 0.05]]), { width: HAIR })
      add(flat([[u - 0.045, 0], [u + 0.045, 0]]), { width: HAIR })
    }
  })
  const zones = print(0.12, 0.2)
  for (let i = 0; i < ZONES.across; i++) {
    for (const side of [1, -1]) letter(zones, String(i + 1), -INNER.u + ((i + 0.5) * INNER.u * 2) / ZONES.across, side * (SHEET.h / 2 - (TRIM + FRAME) / 2), 0.034, 'centre')
  }
  for (let j = 0; j < ZONES.up; j++) {
    for (const side of [-1, 1]) letter(zones, 'ABCDEF'[j], side * (SHEET.w / 2 - (TRIM + FRAME) / 2), INNER.v - ((j + 0.5) * INNER.v * 2) / ZONES.up, 0.034, 'centre')
  }

  // The title block in the frame's lower right corner.
  const ROWS = [TITLE.v1 - 0.17, TITLE.v1 - 0.34]
  const CELLS = [TITLE.u0 + 0.6, TITLE.u0 + 0.96]
  plot(line, 0.16, 0.26, (add) => {
    add(flat([[TITLE.u0, TITLE.v0], [TITLE.u0, TITLE.v1], [TITLE.u1, TITLE.v1]]), { width: HEAVY })
    for (const v of ROWS) add(flat([[TITLE.u0, v], [TITLE.u1, v]]))
    for (const u of CELLS) add(flat([[u, ROWS[1]], [u, TITLE.v0]]))
  })
  const title = print(0.22, 0.32)
  const middle = (TITLE.u0 + TITLE.u1) / 2
  letter(title, 'BLUE SHIELD OF CALIFORNIA', middle, (TITLE.v1 + ROWS[0]) / 2, 0.04, 'centre')
  letter(title, 'TITLE', TITLE.u0 + 0.03, ROWS[0] - 0.035, 0.015)
  letter(title, 'ANDROID APP. SECURITY AND BILLING', middle, ROWS[0] - 0.105, 0.028, 'centre')
  const fields: [string, string, number][] = [['ROLE', 'SOFTWARE ENGINEER INTERN', TITLE.u0], ['DATE', 'JUN TO AUG 2026', CELLS[0]], ['USERS', '500,000+', CELLS[1]]]
  for (const [name, value, u] of fields) {
    letter(title, name, u + 0.03, ROWS[1] - 0.035, 0.015)
    letter(title, value, u + 0.03, ROWS[1] - 0.105, 0.02)
  }

  // Figure 1, the exploded phone. Each layer has its own ink, a film it is drawn on, a soft shadow on the paper,
  // and its name, and the whole layer rises as one.
  const outline = new THREE.Shape(pill(0, 0, 0.5, 1, 0.07).map(([x, y]) => new THREE.Vector2(x, y)))
  const layers = LAYERS.map((layer, k) => {
    const group = new THREE.Group()
    world.scene.add(group)
    const from = 0.26 + k * 0.055
    const local = (points: readonly P2[]) => flat(points.map(([x, y]) => onLayer(k, x, y)))
    const ink = crisp(world.ink({ capacity: 320, color: WHITE, width: 0.0065, chalk: 0.32, grit: 240 }))
    ink.mesh.renderOrder = 11 + k * 2
    group.add(ink.mesh)
    plot(ink, from, from + 0.055, (add) => PHONE[k]((points, options) => add(local(points), options)))
    const shade = world.ink({ capacity: 200, color: '#04122e', width: 0.009, halo: 1.6, opacity: 0 })
    shade.mesh.renderOrder = 2
    PHONE[k]((points, options = {}) => {
      if ((options.width ?? 1) >= 1) shade.line(local(points), { closed: options.closed })
    })
    const film = world.studio.surface({ color: '#a9c6f5', roughness: 0.55, opacity: 0.04, shadow: 0 })
    const pane = world.bare(world.mesh(new THREE.ShapeGeometry(outline).scale(PHONE_SCALE, PHONE_SCALE, 1).rotateX(-Math.PI / 2).translate(layer.u, INK_Y - 0.0006, SHEET.z - layer.v), film))
    pane.renderOrder = 10 + k * 2
    group.add(pane)
    const name = print(from + 0.04, from + 0.09, WHITE, group, 11 + k * 2)
    letter(name, layer.name, layer.u + 0.25 * PHONE_SCALE - 0.18, layer.v + 0.545 * PHONE_SCALE, 0.03)
    return { ...layer, group, ink, shade, film, pane, from }
  })
  // The explosion lines: a dash and dot line from each layer's corner to the same corner of the next layer.
  const links = crisp(world.ink({ capacity: 72, color: WHITE, width: 0.0065 }))
  links.mesh.renderOrder = 20
  const DASHES: readonly P2[] = [[0, 0.2], [0.28, 0.32], [0.4, 0.6], [0.68, 0.72], [0.8, 1]]
  const joints: { k: number; corner: number; t0: number; t1: number; index: number }[] = []
  for (let k = 0; k < LAYERS.length - 1; k++) {
    for (let corner = 0; corner < 4; corner++) {
      for (const [t0, t1] of DASHES) {
        const index = links.line([at(0, 0), at(0, 0.01)], { from: 0.44 + k * 0.02 + t0 * 0.02, to: 0.44 + k * 0.02 + t1 * 0.02, width: HAIR, alpha: 0.8 })
        joints.push({ k, corner, t0, t1, index })
      }
    }
  }
  caption(1, 'ANDROID APP, EXPLODED', -1.8, -0.19, 0.5)

  // The key: the credential bundled in the app. It has an ink of its own, so it can leave the phone.
  const key = crisp(world.ink({ capacity: 48, color: WHITE, width: 0.0065 }))
  key.mesh.renderOrder = 21
  key.mesh.scale.setScalar(PHONE_SCALE)
  const keyShade = world.ink({ capacity: 48, color: '#04122e', width: 0.009, halo: 1.6, opacity: 0 })
  keyShade.mesh.renderOrder = 3
  keyShade.mesh.scale.setScalar(PHONE_SCALE)
  const own = (points: readonly P2[]) => points.map(([x, y]) => new THREE.Vector3(x, 0, -y))
  plot(key, 0.35, 0.375, (add) => KEY((points, options) => add(own(points), options)))
  KEY((points, options = {}) => keyShade.line(own(points), { closed: options.closed }))

  // Figure 2, the replay engine. A node by the phone feeds two lanes: one carries the service token and the other
  // an empty tag. Both end at the API, inside the dashed boundary of the backend.
  caption(2, 'REPLAY ENGINE', MATRIX.u0, -0.19, 0.9)
  plot(line, 0.95, 1.02, (add) => {
    for (const piece of dash([onLayer(0, 0.258, 0.4), [NODE[0] - 0.024, NODE[1] - 0.018]], 0.03, 0.018)) add(flat(piece), { width: FINE })
    add(flat(ring(NODE[0], NODE[1], 0.028, 14)), { closed: true })
    add(flat(ring(NODE[0], NODE[1], 0.008, 6)), { closed: true, width: HEAVY })
  })
  LANES.forEach((v, k) => {
    plot(line, 1.07 + k * 0.06, 1.13 + k * 0.06, (add) => {
      add(flat([[NODE[0] + 0.02, NODE[1] + (k ? -0.02 : 0.02)], [NODE[0] + 0.08, v], [TAG.u - TAG.w / 2, v]]))
      if (k === 0) add(flat(pill(TAG.u, v, TAG.w, TAG.h, 0.02, 3)), { closed: true })
      else for (const piece of dash(pill(TAG.u, v, TAG.w, TAG.h, 0.02, 3), 0.024, 0.018, true)) add(flat(piece), { width: FINE })
      add(flat([[TAG.u + TAG.w / 2, v], [API.u0 - 0.012, v]]))
      add(flat(arrow([API.u0 - 0.008, v], 1, 0)))
    })
  })
  const lanes = print(1.1, 1.2)
  letter(lanes, 'SAME SESSION, WITH SERVICE JWT', NODE[0] + 0.12, LANES[0] + 0.052, 0.032)
  letter(lanes, 'SAME SESSION, WITHOUT SERVICE JWT', NODE[0] + 0.12, LANES[1] - 0.052, 0.032)
  letter(lanes, 'JWT', TAG.u, LANES[0], 0.03, 'centre')
  plot(line, 1.05, 1.17, (add) => {
    for (const piece of dash(pill(1.47, 0.6, 0.66, 1.2, 0.04, 3), 0.05, 0.03, true)) add(flat(piece), { width: FINE })
    add(flat(box(API.u0, API.v0, API.u1, API.v1)), { closed: true, width: HEAVY })
    for (let i = 0; i < 3; i++) {
      add(flat([[API.u0 + 0.06, API.v0 + 0.05 + i * 0.03], [API.u1 - 0.12, API.v0 + 0.05 + i * 0.03]]), { width: HAIR })
      add(flat(ring(API.u1 - 0.07, API.v0 + 0.05 + i * 0.03, 0.007, 6)), { closed: true, width: FINE })
    }
  })
  const backend = print(1.12, 1.2)
  letter(backend, 'BACKEND', 1.47, 1.135, 0.036, 'centre')
  letter(backend, 'API', (API.u0 + API.u1) / 2, API.v0 + 0.21, 0.05, 'centre')

  // The endpoint matrix: a ruled box of 220 ticks that fill in reading order. A seeded pick of them gets a red
  // pencil ring just after its tick lands.
  plot(line, 1.2, 1.25, (add) => {
    add(flat(box(MATRIX.u0, MATRIX.v1, MATRIX.u0 + MATRIX.cols * MATRIX.du, MATRIX.v1 - MATRIX.rows * MATRIX.dv)), { closed: true, width: FINE })
    for (let col = 2; col < MATRIX.cols; col += 2) add(flat([[MATRIX.u0 + col * MATRIX.du, MATRIX.v1], [MATRIX.u0 + col * MATRIX.du, MATRIX.v1 + 0.014]]), { width: HAIR })
  })
  const header = print(1.2, 1.27)
  letter(header, 'API ENDPOINTS TESTED', MATRIX.u0, MATRIX.v1 + 0.05, 0.03)
  letter(header, '220+', MATRIX.u0 + MATRIX.cols * MATRIX.du, MATRIX.v1 + 0.05, 0.03, 'right')
  const count = MATRIX.cols * MATRIX.rows
  const flagged = new Set<number>()
  while (flagged.size < RINGED) flagged.add(Math.floor(random() * count))
  /** A ring as a hand draws it: a little out of round, and run on past where it began. */
  const scrawl = (u: number, v: number, r: number): P2[] => {
    const start = random() * Math.PI * 2
    const wobble = random() * Math.PI * 2
    return Array.from({ length: 17 }, (_, i) => {
      const a = start + (i / 15) * Math.PI * 2
      const reach = r * (1 + 0.1 * Math.sin(a * 2 + wobble) + i * 0.006)
      return [u + Math.cos(a) * reach, v + Math.sin(a) * reach * 0.92] as const
    })
  }
  for (let i = 0; i < count; i++) {
    const [u, v] = cell(i % MATRIX.cols, Math.floor(i / MATRIX.cols))
    const t = lerp(FILL[0], FILL[1], i / count)
    line.line(flat([[u, v - 0.012], [u, v + 0.012]]), { from: t, to: t + 0.002, width: 1.2 })
    if (flagged.has(i)) red.line(flat(scrawl(u, v, 0.025)), { from: t + 0.004, to: t + 0.018, width: 0.85 })
  }
  red.line(flat(scrawl(MATRIX.u0 + 0.03, -0.055, 0.025)), { from: 1.49, to: 1.51, width: 0.85 })
  const legend = print(1.5, 1.57, RED)
  letter(legend, 'RESPONSES MATCHED. TOKEN IGNORED.', MATRIX.u0 + 0.09, -0.055, 0.028)

  // The credential store in the backend: a box with a dashed seat for the key, joined to the API above it.
  plot(line, 1.55, 1.63, (add) => {
    add(flat(box(VAULT.u0, VAULT.v0, VAULT.u1, VAULT.v1)), { closed: true, width: HEAVY })
    for (const piece of dash(pill(KEY_HOME[0], KEY_HOME[1], 0.14, 0.33, 0.03, 3), 0.026, 0.02, true)) add(flat(piece), { width: FINE, alpha: 0.8 })
    add(flat([[KEY_HOME[0], VAULT.v1 + 0.02], [KEY_HOME[0], API.v0 - 0.02]]))
    add(flat(arrow([KEY_HOME[0], VAULT.v1 + 0.012], 0, -1)))
    add(flat(arrow([KEY_HOME[0], API.v0 - 0.012], 0, 1)))
  })
  const vault = print(1.58, 1.65)
  letter(vault, 'CREDENTIALS', KEY_HOME[0], VAULT.v1 - 0.052, 0.026, 'centre')
  letter(vault, 'AUTH', KEY_HOME[0] + 0.04, (VAULT.v1 + API.v0) / 2, 0.026)
  // Once the key has gone, a red cross marks its empty seat on the phone's board. The cross rides the board's layer.
  // When the key is seated in the backend, a red tick goes beside it.
  const cross = crisp(world.ink({ capacity: 2, color: RED, width: 0.0085, chalk: 0.85, grit: 120 }))
  cross.mesh.renderOrder = 14
  layers[1].group.add(cross.mesh)
  for (const side of [-1, 1]) {
    cross.line(flat([[KEY_SEAT[0] - side * 0.06, KEY_SEAT[1] - 0.115], [KEY_SEAT[0] + side * 0.06, KEY_SEAT[1] + 0.115]]), { from: 1.75 + (side + 1) * 0.01, to: 1.77 + (side + 1) * 0.01 })
  }
  red.line(flat([[VAULT.u1 - 0.125, 0.17], [VAULT.u1 - 0.1, 0.138], [VAULT.u1 - 0.04, 0.225]]), { from: 1.812, to: 1.83, width: 1.2 })

  // Figure 3, the billing and payment plan: five screens joined by arrows and plotted in order, under two brackets.
  caption(3, 'BILLING AND PAYMENT FLOWS', -1.8, -1.15, 1.94)
  const screenU = (i: number) => SCREEN.u0 + i * SCREEN.step
  FLOW.forEach((draw, i) => {
    const from = 2.04 + i * 0.085
    const local = (points: readonly P2[]) => flat(points.map(([x, y]) => [screenU(i) + x, SCREEN.v + y] as const))
    plot(line, from, from + 0.07, (add) => {
      add(local(pill(0, 0, SCREEN.w, SCREEN.h, 0.035, 4)), { closed: true, width: HEAVY })
      add(local([[-0.14, 0.222], [0.14, 0.222]]), { width: FINE })
      add(local([[-0.035, -0.246], [0.035, -0.246]]))
      draw((points, options) => add(local(points), options))
    })
    if (i < FLOW.length - 1) {
      plot(line, from + 0.07, from + 0.085, (add) => {
        add(flat([[screenU(i) + SCREEN.w / 2 + 0.03, SCREEN.v], [screenU(i + 1) - SCREEN.w / 2 - 0.034, SCREEN.v]]))
        add(flat(arrow([screenU(i + 1) - SCREEN.w / 2 - 0.03, SCREEN.v], 1, 0)))
      })
    }
  })
  const bracket = (label: string, first: number, last: number, from: number) => {
    const u0 = screenU(first) - SCREEN.w / 2
    const u1 = screenU(last) + SCREEN.w / 2
    const v = SCREEN.v + SCREEN.h / 2 + 0.055
    plot(line, from, from + 0.04, (add) => add(flat([[u0, v - 0.025], [u0, v], [u1, v], [u1, v - 0.025]]), { width: FINE }))
    letter(print(from + 0.01, from + 0.07), label, (u0 + u1) / 2, v + 0.048, 0.032, 'centre')
  }
  bracket('BILLING', 0, 1, 2.2)
  bracket('PAYMENT', 2, 4, 2.44)
  letter(print(2.46, 2.53), 'REDESIGNED AND SHIPPED', screenU(4) + SCREEN.w / 2, -1.15, 0.026, 'right')

  // The risk register: a ruled box above the title block with twelve numbered red triangles. Each is struck
  // through in turn, and a note closes the count.
  plot(line, 2.38, 2.46, (add) => {
    add(flat([[REGISTER.u0, REGISTER.v0], [REGISTER.u0, REGISTER.v1], [REGISTER.u1, REGISTER.v1]]), { width: HEAVY })
    add(flat([[REGISTER.u0, REGISTER.rule], [REGISTER.u1, REGISTER.rule]]))
    add(flat([[REGISTER.u0, -0.56], [REGISTER.u1, -0.56]]), { width: HAIR })
    for (let i = 1; i < 6; i++) add(flat([[REGISTER.u0 + i * 0.2, REGISTER.rule], [REGISTER.u0 + i * 0.2, REGISTER.v0]]), { width: HAIR })
  })
  letter(print(2.42, 2.5), 'CRASH AND DATA-INTEGRITY RISKS', REGISTER.u0 + 0.03, (REGISTER.v1 + REGISTER.rule) / 2, 0.024)
  const numbers = print(2.46, 2.56, RED)
  for (let i = 0; i < RISKS; i++) {
    const [u, v] = risk(i)
    const lean = (random() - 0.5) * 0.012
    red.line(flat([[u - 0.068 + lean, v - 0.05], [u + 0.068 + lean, v - 0.048], [u + lean * 2, v + 0.068]]), { closed: true, from: 2.44 + i * 0.008, to: 2.452 + i * 0.008 })
    letter(numbers, String(i + 1), u, v - 0.012, 0.024, 'centre')
    red.line(flat([[u - 0.088, v - 0.052 + lean], [u + 0.09, v + 0.06 - lean]]), { from: struck(i), to: struck(i) + 0.016, width: 1.3 })
  }
  letter(print(2.9, 2.95, RED), 'ALL 12 FIXED', REGISTER.u1 - 0.03, (REGISTER.v1 + REGISTER.rule) / 2, 0.024, 'right')

  // Every print becomes one mesh on its parent.
  for (const made of prints) {
    made.mesh = world.bare(world.mesh(mergeGeometries(made.quads), made.material))
    made.mesh.renderOrder = made.order
    made.parent.add(made.mesh)
  }

  const inks = [line, red, links, key, cross, ...layers.map((layer) => layer.ink)]
  const anchors = { lanes: at(0.2, (LANES[0] + LANES[1]) / 2), vault: at(KEY_HOME[0], VAULT.v0 + 0.06), flow: at(screenU(2), SCREEN.v + SCREEN.h / 2), risks: at(risk(3)[0], risk(3)[1] + 0.06) }
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const p = new THREE.Vector3()
  const q = new THREE.Vector3()
  let lifted = -1

  return world.finish((state) => {
    // A row shows the finished drawing, which is the journey's last moment.
    const journey = state.frame.mode === 'journey'
    const time = journey ? state.clock : 4
    for (let i = 0; i < inks.length; i++) inks[i].reveal(time)
    for (let i = 0; i < prints.length; i++) {
      const made = prints[i]
      const shown = glide(time, made.from, made.to)
      made.material.uniforms.uOpacity.value = shown
      if (made.mesh) made.mesh.visible = shown > 0
    }

    // The phone's layers rise off the sheet, each with its shadow sliding out from under it. On a row they spread
    // further while the pointer is over the world.
    const lift = glide(time, LIFT[0], LIFT[1]) * (journey ? 1 : 1 + 0.4 * state.frame.hover)
    for (let i = 0; i < layers.length; i++) {
      const layer = layers[i]
      const height = lift * layer.h
      layer.group.position.y = height
      layer.shade.mesh.position.set(SUN[0] * height, -0.0005, SUN[1] * height)
      layer.shade.opacity(0.7 * smooth(ramp(height, 0.004, 0.05)))
      const drawn = ramp(time, layer.from, layer.from + 0.055)
      layer.film.uniforms.uOpacity.value = 0.04 * drawn
      layer.pane.visible = drawn > 0
    }
    footprints.opacity(0.34 * Math.max(0, 1 - lift))
    if (lift !== lifted) {
      lifted = lift
      for (let i = 0; i < joints.length; i++) {
        const joint = joints[i]
        const lower = LAYERS[joint.k]
        const upper = LAYERS[joint.k + 1]
        const from = CORNERS[joint.k][joint.corner]
        const to = CORNERS[joint.k + 1][joint.corner]
        a.set(lower.u + from[0] * PHONE_SCALE, INK_Y + lift * lower.h, SHEET.z - lower.v - from[1] * PHONE_SCALE)
        b.set(upper.u + to[0] * PHONE_SCALE, INK_Y + lift * upper.h, SHEET.z - upper.v - to[1] * PHONE_SCALE)
        links.move(joint.index, p.lerpVectors(a, b, joint.t0), q.lerpVectors(a, b, joint.t1))
      }
    }

    // The key rides the phone's board until the work act carries it over the sheet and sets it down in the backend.
    const flown = glide(time, FLIGHT[0], FLIGHT[1])
    const aloft = lift * LAYERS[1].h * (1 - flown) + Math.sin(Math.PI * flown) * 0.3
    const u = lerp(KEY_SEAT[0], KEY_HOME[0], flown)
    const v = lerp(KEY_SEAT[1], KEY_HOME[1], flown)
    key.mesh.position.set(u, INK_Y + aloft, SHEET.z - v)
    key.mesh.rotation.y = Math.sin(Math.PI * flown) * 0.5
    keyShade.mesh.position.set(u + SUN[0] * aloft, INK_Y - 0.0005, SHEET.z - v + SUN[1] * aloft)
    keyShade.mesh.rotation.y = key.mesh.rotation.y
    keyShade.opacity(0.7 * smooth(ramp(aloft, 0.004, 0.05)) * ramp(time, 0.35, 0.375))

    world.anchors.set('lanes', anchors.lanes)
    world.anchors.set('vault', time > 1.58 ? anchors.vault : null)
    world.anchors.set('flow', anchors.flow)
    world.anchors.set('risks', time > 2.44 ? anchors.risks : null)
  })
}

export default scene
