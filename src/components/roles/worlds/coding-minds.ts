/**
 * The Coding Minds world: an algorithms lesson on a slate blackboard. A slab of slate in an oak frame leans back a
 * few degrees, with a ledge of chalk, a felt eraser, and a wooden pointer. Everything on the slate is chalk: a
 * heading, a diagram of the chosen algorithm, the Python for it, and the three languages the students build in.
 *
 * In a row the board shows a lesson in mid run. On the journey page the arrival sends the eraser across the slate,
 * which leaves the heading and a faint diagram. The work act draws the diagram and the code and then steps the real
 * algorithm on a fixed input: bubble sort slides its bars past each other, breadth-first search rings each node in
 * visit order, and binary search narrows its brackets onto the target, while a marker follows the line of code that
 * runs. The last act ticks the result and chalks Python, C++, and JavaScript above the ledge. Every motion follows
 * the scroll, except the short wipe and redraw after the visitor chooses another algorithm.
 *
 * Yellow chalk marks what the algorithm is looking at, blue marks what it has finished with, and pink marks the
 * result.
 */
import * as THREE from 'three'
import { clamp01, glide, lerp, linear, mulberry32, ramp, smooth } from '../worldkit/math'
import { FONT, type Region } from '../worldkit/text'
import type { Ink } from '../worldkit/ink'
import type { Shot } from '../worldkit/rig'
import { createWorld, type World } from '../worldkit/world'
import type { IslandFactory } from '../types'

/** The board leans back by this many radians around its bottom edge. */
const TILT = 0.1
const FACE = new THREE.Matrix4().makeRotationX(-TILT)
/** A point on the board in world space: u across, v up the slate, w out of it. */
const board = (u: number, v: number, w = 0): [number, number, number] => {
  const p = new THREE.Vector3(u, v, w).applyMatrix4(FACE)
  return [p.x, p.y, p.z]
}

/** The slate's size and the v of its centre, and the top of the ledge. */
const SLATE = { w: 3.4, h: 2.1, v: 1.33 }
const LEDGE_V = 0.19
/** How far each layer lies out from the stone: the print, the chalk lines, the stone's pits, and the haze. */
const W_TEXT = 0.002
const W_INK = 0.003
const W_PITS = 0.004
const W_HAZE = 0.005

const CHALK = { white: '#f4f0e3', yellow: '#f6d660', blue: '#86c0ea', pink: '#f49ab6' } as const
const WHITE = linear(CHALK.white)
const YELLOW = linear(CHALK.yellow)
const BLUE = linear(CHALK.blue)
const PINK = linear(CHALK.pink)
/** A chalk line's width in world units, the grain's cycles per world unit, and the soft edge of an eraser pass. */
const STROKE = 0.02
const GRIT = 120
const BAND = 0.3

/** Which wipes rub a stroke or a letter out: none, the lesson's, the heading's, or the languages'. */
const KEEP = 0
const LESSON = 1
const HEADING = 2
const LANGUAGES = 3

/**
 * The code block: its left edge, the centre of its first line, and its line height in world units, then its font size
 * and line height in atlas pixels.
 */
const CODE = { u: 0.2, v: 1.94, line: 0.094, px: 36, linePx: 54 }
/** World units per atlas pixel of the code. */
const CODE_UNIT = CODE.line / CODE.linePx

type Point = readonly [number, number]

/** The fixed inputs the three algorithms run on: a list to sort, a graph as adjacency lists, and a sorted list. */
const SORT_INPUT = [4, 2, 6, 1, 5, 3] as const
const GRAPH: Readonly<Record<string, readonly string[]>> = { A: ['B', 'C'], B: ['A', 'D', 'E'], C: ['A', 'E', 'F'], D: ['B'], E: ['B', 'C', 'G'], F: ['C', 'G'], G: ['E', 'F'] }
const SEARCH_INPUT = [2, 5, 8, 12, 16, 23, 38, 45, 56] as const
const SEARCH_TARGET = 12

/** The Python chalked beside each diagram. The functions below run the same steps to pose the diagrams. */
const SORT_CODE = [
  'def bubble_sort(a):',
  '  n = len(a)',
  '  for i in range(n - 1):',
  '    for j in range(n - 1 - i):',
  '      if a[j] > a[j+1]:',
  '        a[j], a[j+1] = a[j+1], a[j]',
  '  return a',
]
const BFS_CODE = [
  'def bfs(graph, start):',
  '  seen = [start]',
  '  queue = [start]',
  '  while queue:',
  '    node = queue.pop(0)',
  '    for nxt in graph[node]:',
  '      if nxt not in seen:',
  '        seen.append(nxt)',
  '        queue.append(nxt)',
  '  return seen',
]
const SEARCH_CODE = [
  'def binary_search(a, target):',
  '  lo, hi = 0, len(a) - 1',
  '  while lo <= hi:',
  '    mid = (lo + hi) // 2',
  '    if a[mid] == target:',
  '      return mid',
  '    if a[mid] < target:',
  '      lo = mid + 1',
  '    else:',
  '      hi = mid - 1',
  '  return -1',
]

/**
 * Runs bubble sort on `input` and records every comparison: the left position of the pair, whether it swapped, which
 * bar stood at each position before and after it, and how many positions at the end were already sorted.
 */
function bubbleSteps(input: readonly number[]) {
  const a = [...input]
  const order = a.map((_, i) => i)
  const n = a.length
  const steps: { j: number; swap: boolean; before: number[]; after: number[]; sorted: number; last: boolean }[] = []
  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < n - 1 - i; j++) {
      const swap = a[j] > a[j + 1]
      const before = [...order]
      if (swap) {
        const value = a[j]
        a[j] = a[j + 1]
        a[j + 1] = value
        const bar = order[j]
        order[j] = order[j + 1]
        order[j + 1] = bar
      }
      steps.push({ j, swap, before, after: [...order], sorted: i, last: j === n - 2 - i })
    }
  }
  return { steps, result: a }
}

/** Runs breadth-first search from `start` and records each visit with the neighbours it found, in queue order. */
function bfsVisits(graph: Readonly<Record<string, readonly string[]>>, start: string) {
  const seen = [start]
  const queue = [start]
  const visits: { node: string; found: string[] }[] = []
  while (queue.length > 0) {
    const node = queue.shift() as string
    const found: string[] = []
    for (const next of graph[node]) {
      if (!seen.includes(next)) {
        seen.push(next)
        queue.push(next)
        found.push(next)
      }
    }
    visits.push({ node, found })
  }
  return { visits, order: seen }
}

/** Runs binary search for `target` and records each probe: the bounds, the middle, and the sign of the comparison. */
function searchProbes(a: readonly number[], target: number) {
  let lo = 0
  let hi = a.length - 1
  const probes: { lo: number; hi: number; mid: number; sign: number }[] = []
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2)
    const sign = Math.sign(a[mid] - target)
    probes.push({ lo, hi, mid, sign })
    if (sign === 0) return { probes, found: mid }
    if (sign < 0) lo = mid + 1
    else hi = mid - 1
  }
  return { probes, found: -1 }
}

/** A tile of holes that chalked print is rubbed with, so letters break up the way chalk does on stone. */
let grainTile: HTMLCanvasElement | null = null
function grainOf(): HTMLCanvasElement {
  if (grainTile) return grainTile
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const g = canvas.getContext('2d', { willReadFrequently: true })
  if (g) {
    const random = mulberry32(4091)
    const clumps = Float32Array.from({ length: 64 * 64 }, () => random())
    const image = g.createImageData(size, size)
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const value = random() * 0.62 + clumps[(y >> 2) * 64 + (x >> 2)] * 0.38
        image.data[(y * size + x) * 4 + 3] = value < 0.27 ? 235 : value < 0.4 ? 110 : value < 0.5 ? 30 : 0
      }
    }
    g.putImageData(image, 0, 0)
  }
  grainTile = canvas
  return canvas
}
/** Rubs the grain into everything painted so far in a region `w` by `h`, at a strength of 0 to 1. */
function rub(g: CanvasRenderingContext2D, w: number, h: number, strength = 1) {
  const pattern = g.createPattern(grainOf(), 'repeat')
  if (!pattern) return
  g.save()
  g.globalCompositeOperation = 'destination-out'
  g.globalAlpha = strength
  g.fillStyle = pattern
  g.fillRect(0, 0, w, h)
  g.restore()
}

/**
 * Letters `text` by hand from x, centred on y: every letter sits a little off its line and is gone over three times,
 * the way a chalk stroke is. A line wider than `fit` is narrowed to it, and `centred` centres the line on x.
 */
function chalked(g: CanvasRenderingContext2D, text: string, x: number, y: number, px: number, family: string, weight: number, random: () => number, fit = Infinity, centred = false) {
  g.font = `${weight} ${px}px ${family}`
  g.textBaseline = 'middle'
  g.textAlign = 'center'
  g.fillStyle = '#fff'
  g.strokeStyle = '#fff'
  g.lineJoin = 'round'
  g.lineWidth = px * 0.05
  const widths = Array.from(text, (c) => g.measureText(c).width)
  const total = widths.reduce((sum, w) => sum + w, 0)
  const squeeze = Math.min(1, fit / Math.max(total, 1))
  let at = centred ? x - (total * squeeze) / 2 : x
  Array.from(text).forEach((c, i) => {
    const w = widths[i] * squeeze
    if (c !== ' ') {
      g.save()
      g.translate(at + w / 2 + (random() - 0.5) * px * 0.03, y + (random() - 0.5) * px * 0.07)
      g.rotate((random() - 0.5) * 0.07)
      g.scale(squeeze, 1)
      g.globalAlpha = 0.5
      g.strokeText(c, 0, 0)
      g.fillText(c, -0.7, 0.6)
      g.globalAlpha = 0.8
      g.fillText(c, 0.4, -0.3)
      g.restore()
    }
    at += w
  })
}

interface StrokeStyle {
  /** The reveal-clock times at which the chalk starts and ends the stroke. */
  from?: number
  to?: number
  color?: string
  /** Multiples of the chalk's width and opacity. */
  width?: number
  alpha?: number
  closed?: boolean
  /** Which wipes rub the stroke out. */
  group?: number
  /** The longest piece a line is cut into, so a wipe crosses it gradually. */
  piece?: number
  /** How much of the stroke shows at first, 1 by default. */
  level?: number
  /** How far apart the stroke's strands lie, as a multiple of a line's. A wide spread hatches an area. */
  spread?: number
}

/**
 * Chalk strokes on the board: one ink whose strokes each keep a level the lesson sets, and fade as a wipe passes
 * their place on the board. Segments are numbered in the order they are appended.
 */
interface Chalk {
  ink: Ink
  /** Appends a hand-drawn line through `points` and returns its first segment. */
  line(points: readonly Point[], style?: StrokeStyle): number
  /** Appends one straight segment and returns its index. */
  seg(u0: number, v0: number, u1: number, v1: number, style?: StrokeStyle): number
  /** Moves a segment. */
  put(index: number, u0: number, v0: number, u1: number, v1: number): void
  /** Sets how much of `count` segments from `first` shows, 0 to 1. */
  set(first: number, count: number, level: number): void
  /** Applies the levels and the wipes. `ghost` shows a stroke only where its wipe has passed. */
  flush(sweeps: Float32Array, ghost?: boolean): void
  readonly count: number
}

/** A chalk line is three strands side by side, so the stone's grain shows between them along the stroke. */
const STRANDS = 3
/** How hard each strand is pressed, and a strand's width and the strands' spacing as shares of the line's width. */
const PRESS = [0.9, 1, 0.8]
const STRAND_WIDTH = 0.46
const STRAND_GAP = 0.33

function createChalk(world: World, parent: THREE.Object3D, capacity: number, opacity = 1, seed = 1): Chalk {
  const ink = world.ink({ capacity: capacity * STRANDS, color: CHALK.white, width: STROKE, minPx: 1.1, chalk: 0.95, grit: GRIT, opacity })
  parent.add(ink.mesh)
  ink.mesh.renderOrder = 3
  const level = new Float32Array(capacity).fill(1)
  const weight = new Float32Array(capacity).fill(1)
  const drawn = new Float32Array(capacity).fill(-1)
  const at = new Float32Array(capacity)
  const gap = new Float32Array(capacity)
  const group = new Uint8Array(capacity)
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const random = mulberry32(seed)
  let count = 0
  /** Sets a and b to strand k of the segment from (u0, v0) to (u1, v1), `spacing` apart across it. */
  const strand = (k: number, u0: number, v0: number, u1: number, v1: number, spacing: number) => {
    const length = Math.hypot(u1 - u0, v1 - v0) || 1
    const du = (-(v1 - v0) / length) * (k - 1) * spacing
    const dv = ((u1 - u0) / length) * (k - 1) * spacing
    a.set(u0 + du, v0 + dv, W_INK)
    b.set(u1 + du, v1 + dv, W_INK)
  }
  const append = (u0: number, v0: number, u1: number, v1: number, style: StrokeStyle, from?: number, to?: number) => {
    if (count >= capacity) return count - 1
    const i = count++
    const wide = style.width ?? 1
    gap[i] = STROKE * STRAND_GAP * wide * (style.spread ?? 1)
    for (let k = 0; k < STRANDS; k++) {
      strand(k, u0, v0, u1, v1, gap[i])
      ink.line([a, b], { from, to, color: style.color, width: wide * STRAND_WIDTH })
    }
    at[i] = (u0 + u1) / 2
    // The hand presses a little harder on some pieces than on others.
    weight[i] = (style.alpha ?? 1) * (0.86 + random() * 0.14)
    level[i] = style.level ?? 1
    group[i] = style.group ?? KEEP
    return i
  }
  return {
    ink,
    line(points, style = {}) {
      const piece = style.piece ?? 0.09
      const ends = style.closed ? [...points, points[0]] : points
      const path: Point[] = []
      ends.forEach(([u, v], i) => {
        if (i > 0) {
          // A long run is cut into pieces that stray a hair from the straight line, as a hand does.
          const [u0, v0] = ends[i - 1]
          const length = Math.hypot(u - u0, v - v0)
          const cuts = Math.max(1, Math.ceil(length / piece))
          for (let s = 1; s < cuts; s++) {
            const stray = (random() - 0.5) * 0.007
            path.push([lerp(u0, u, s / cuts) - ((v - v0) / length) * stray, lerp(v0, v, s / cuts) + ((u - u0) / length) * stray])
          }
        }
        path.push([u, v])
      })
      // The chalk reaches each piece in turn between the stroke's two times.
      let total = 0
      for (let i = 1; i < path.length; i++) total += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1])
      const from = style.from ?? 0
      const to = style.to ?? from
      const first = count
      let walked = 0
      for (let i = 1; i < path.length; i++) {
        const t0 = from + ((to - from) * walked) / Math.max(total, 1e-6)
        walked += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1])
        append(path[i - 1][0], path[i - 1][1], path[i][0], path[i][1], style, t0, from + ((to - from) * walked) / Math.max(total, 1e-6))
      }
      return first
    },
    seg(u0, v0, u1, v1, style = {}) {
      return append(u0, v0, u1, v1, style, style.from, style.to)
    },
    put(index, u0, v0, u1, v1) {
      for (let k = 0; k < STRANDS; k++) {
        strand(k, u0, v0, u1, v1, gap[index])
        ink.move(index * STRANDS + k, a, b)
      }
      at[index] = (u0 + u1) / 2
    },
    set(first, span, value) {
      for (let i = first; i < first + span; i++) level[i] = value
    },
    flush(sweeps, ghost = false) {
      for (let i = 0; i < count; i++) {
        const passed = smooth((sweeps[group[i]] - at[i]) / BAND)
        const value = weight[i] * level[i] * (ghost ? passed : 1 - passed)
        if (Math.abs(value - drawn[i]) < 0.002) continue
        drawn[i] = value
        for (let k = 0; k < STRANDS; k++) ink.fade(i * STRANDS + k, value * PRESS[k])
      }
    },
    get count() { return count },
  }
}

interface LetterStyle {
  /** Centres the print on u. It starts at u otherwise. */
  centre?: boolean
  group?: number
  /** The share of the region's height the print uses, from its top: a line of a block. */
  band?: readonly [number, number]
  color?: readonly number[]
}

/**
 * Chalked print on the board: quads on the atlas in one mesh. Each is written from its left edge by its `show`, and
 * rubbed out from its left edge as a wipe passes.
 */
interface Letters {
  /** Adds print `height` world units tall at (u, v), v its centre, and returns its index. It starts unwritten. */
  add(region: Region, u: number, v: number, height: number, style?: LetterStyle): number
  /** Sets how much is written, 0 to 1 from the left. */
  show(index: number, written: number): void
  place(index: number, u: number, v: number): void
  /** Sets the print's colour, linear light. */
  tint(index: number, r: number, g: number, b: number): void
  flush(sweeps: Float32Array): void
}

function createLetters(world: World, parent: THREE.Object3D, capacity: number, material: THREE.Material, w: number, order: number): Letters {
  const position = new THREE.BufferAttribute(new Float32Array(capacity * 12), 3).setUsage(THREE.DynamicDrawUsage)
  const uv = new THREE.BufferAttribute(new Float32Array(capacity * 8), 2).setUsage(THREE.DynamicDrawUsage)
  const color = new THREE.BufferAttribute(new Float32Array(capacity * 12).fill(1), 3).setUsage(THREE.DynamicDrawUsage)
  const normal = new THREE.BufferAttribute(new Float32Array(capacity * 12), 3)
  const index: number[] = []
  for (let i = 0; i < capacity; i++) {
    for (let k = 0; k < 4; k++) normal.setXYZ(i * 4 + k, 0, 0, 1)
    index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3)
  }
  const geometry = world.keep(new THREE.BufferGeometry())
  geometry.setAttribute('position', position)
  geometry.setAttribute('uv', uv)
  geometry.setAttribute('color', color)
  geometry.setAttribute('normal', normal)
  geometry.setIndex(index)
  geometry.setDrawRange(0, 0)
  const mesh = world.bare(new THREE.Mesh(geometry, material))
  mesh.frustumCulled = false
  mesh.renderOrder = order
  parent.add(mesh)
  /** Per print: its left edge, bottom, width, and height, then its texture rectangle from the top left. */
  const rect = new Float32Array(capacity * 4)
  const tex = new Float32Array(capacity * 4)
  const written = new Float32Array(capacity)
  const centred = new Uint8Array(capacity)
  const group = new Uint8Array(capacity)
  const last = new Float32Array(4).fill(NaN)
  let count = 0
  let dirty = true
  return {
    add(region, u, v, height, style = {}) {
      const i = count++
      const [top, bottom] = style.band ?? [0, 1]
      const wide = (height * region.w) / (region.h * (bottom - top))
      rect.set([style.centre ? u - wide / 2 : u, v - height / 2, wide, height], i * 4)
      tex.set([region.u0, region.v1 - top * (region.v1 - region.v0), region.u1, region.v1 - bottom * (region.v1 - region.v0)], i * 4)
      centred[i] = style.centre ? 1 : 0
      group[i] = style.group ?? KEEP
      const c = style.color ?? WHITE
      for (let k = 0; k < 4; k++) color.setXYZ(i * 4 + k, c[0], c[1], c[2])
      color.needsUpdate = true
      geometry.setDrawRange(0, count * 6)
      dirty = true
      return i
    },
    show(i, value) {
      if (written[i] === value) return
      written[i] = value
      dirty = true
    },
    place(i, u, v) {
      const left = centred[i] ? u - rect[i * 4 + 2] / 2 : u
      const low = v - rect[i * 4 + 3] / 2
      if (rect[i * 4] === left && rect[i * 4 + 1] === low) return
      rect[i * 4] = left
      rect[i * 4 + 1] = low
      dirty = true
    },
    tint(i, r, g, b) {
      if (Math.abs(color.getX(i * 4) - r) + Math.abs(color.getY(i * 4) - g) + Math.abs(color.getZ(i * 4) - b) < 0.003) return
      for (let k = 0; k < 4; k++) color.setXYZ(i * 4 + k, r, g, b)
      color.needsUpdate = true
    },
    flush(sweeps) {
      if (!dirty && sweeps[0] === last[0] && sweeps[1] === last[1] && sweeps[2] === last[2] && sweeps[3] === last[3]) return
      last.set(sweeps)
      dirty = false
      for (let i = 0; i < count; i++) {
        const left = rect[i * 4]
        const low = rect[i * 4 + 1]
        const wide = rect[i * 4 + 2]
        // The cut sits in the middle of the wipe's soft edge.
        const from = clamp01((sweeps[group[i]] - BAND / 2 - left) / wide)
        const to = Math.max(from, written[i])
        const x0 = left + wide * from
        const x1 = left + wide * to
        const s0 = lerp(tex[i * 4], tex[i * 4 + 2], from)
        const s1 = lerp(tex[i * 4], tex[i * 4 + 2], to)
        position.setXYZ(i * 4, x0, low, w)
        position.setXYZ(i * 4 + 1, x1, low, w)
        position.setXYZ(i * 4 + 2, x1, low + rect[i * 4 + 3], w)
        position.setXYZ(i * 4 + 3, x0, low + rect[i * 4 + 3], w)
        uv.setXY(i * 4, s0, tex[i * 4 + 3])
        uv.setXY(i * 4 + 1, s1, tex[i * 4 + 3])
        uv.setXY(i * 4 + 2, s1, tex[i * 4 + 1])
        uv.setXY(i * 4 + 3, s0, tex[i * 4 + 1])
      }
      position.needsUpdate = true
      uv.needsUpdate = true
    },
  }
}

/** One algorithm's chalk: its diagram, and what the board needs to step it and to mark its code. */
interface Lesson {
  main: Chalk
  ghost: Chalk
  /** The step clock's length, and the step a row shows. */
  length: number
  showcase: number
  /** Where the diagram's callout lands. */
  anchor: Point
  title: number
  /** The heading's underline in the board's own chalk: its first segment and its count. */
  rule: readonly [number, number]
  code: number[]
  /** The u at which each line of the code ends. */
  ends: number[]
  caption: number
  /** Every print of the lesson, to unwrite when another lesson takes the board. */
  prints: number[]
  /** Poses the diagram: how much of it is drawn, 0 to 1, and the step clock. */
  pose(draw: number, step: number): void
  /** The line of code that runs at a step, as a line number that glides between lines. */
  line(step: number): number
}

const blend = (c: number, yellow: number, blue: number, pink: number) => lerp(lerp(lerp(WHITE[c], YELLOW[c], yellow), BLUE[c], blue), PINK[c], pink)
/**
 * Tints a print between the chalks: white, then yellow, blue, and pink by their shares, each laid over the one
 * before. `faded` dims it toward the stone.
 */
function shade(print: Letters, index: number, yellow: number, blue: number, pink = 0, faded = 0) {
  const k = 1 - 0.68 * faded
  print.tint(index, blend(0, yellow, blue, pink) * k, blend(1, yellow, blue, pink) * k, blend(2, yellow, blue, pink) * k)
}

const HOME: Shot = { at: board(0.02, 1.3), span: [3.72, 2.62], yaw: 0.44, pitch: 0.1 }
const KNOTS = [
  { t: 0, shot: HOME },
  { t: 0.6, shot: { at: board(0, 1.3), span: [3.95, 2.62], yaw: 0.2, pitch: 0.07 } },
  { t: 1.14, shot: { at: board(-0.8, 1.42), span: [2.0, 1.36], yaw: 0.12, pitch: 0.05, pool: 1.7 } },
  { t: 1.44, shot: { at: board(-0.74, 1.4), span: [1.86, 1.28], yaw: 0.04, pitch: 0.04, pool: 1.7 } },
  { t: 1.58, shot: { at: board(0.46, 1.46), span: [2.2, 1.3], yaw: -0.1, pitch: 0.04, pool: 1.8 } },
  { t: 1.72, shot: { at: board(0.52, 1.44), span: [2.08, 1.24], yaw: -0.14, pitch: 0.04, pool: 1.8 } },
  { t: 1.86, shot: { at: board(0, 1.46), span: [3.24, 1.4], yaw: 0.06, pitch: 0.05, pool: 2.3 } },
  { t: 2, shot: { at: board(0, 1.42), span: [3.16, 1.4], yaw: 0.1, pitch: 0.06, pool: 2.3 } },
  { t: 2.22, shot: { at: board(-0.86, 0.88, 0.1), span: [2.0, 1.3], yaw: 0.16, pitch: 0.14, pool: 1.6 } },
  { t: 2.46, shot: { at: board(-0.72, 0.82, 0.1), span: [1.9, 1.22], yaw: 0.1, pitch: 0.16, pool: 1.6 } },
  { t: 2.7, shot: { at: board(0.74, 0.74, 0.1), span: [1.96, 1.18], yaw: -0.1, pitch: 0.17, pool: 1.6 } },
  { t: 2.9, shot: { at: board(0.82, 0.7, 0.1), span: [1.84, 1.12], yaw: -0.16, pitch: 0.19, pool: 1.6 } },
  { t: 3, shot: { at: board(0.84, 0.69, 0.1), span: [1.8, 1.1], yaw: -0.18, pitch: 0.2, pool: 1.6 } },
] as const

const scene: IslandFactory = (ctx) => {
  const world = createWorld(ctx, {
    look: {
      keyFrom: [-0.8, 0.72, 0.44], key: '#fff0dc', keyPower: 1.7,
      sky: '#9aa7bd', ground: '#5e5548', fillPower: 0.32,
      boxFrom: [0.85, 0.2, 0.5], box: '#b6c8ee', boxPower: 0.55,
      backdrop: '#000000', fog: [12, 30], poolDim: 0.5,
    },
    home: HOME,
    knots: KNOTS,
    atlas: [2048, 2048],
  })
  const { atlas } = world
  const random = mulberry32(1871)

  const oakSurface = { color: '#b0834a', tone: '#80562b', pattern: 'wood', scale: 1.3, roughness: 0.5, coat: 0.22, bump: 0.4 } as const
  const oak = world.surface(oakSurface)
  const oakUp = world.surface({ ...oakSurface, grain: 1 })
  const backing = world.surface({ color: '#5c4128', tone: '#38281a', pattern: 'wood', scale: 1.1, roughness: 0.85, bump: 0.3 })
  const slate = world.surface({ color: '#2a3136', tone: '#384147', pattern: 'slate', scale: 0.8, roughness: 0.78, bump: 0.3 })
  const stick = world.surface({ color: '#ffffff', pattern: 'powder', scale: 1, roughness: 1, bump: 0.6 })
  const brass = world.surface({ color: '#c69a48', pattern: 'brushed', scale: 3, roughness: 0.3, metalness: 0.85 })

  // The board: a backing, the slate, and an oak frame of two stiles, two rails, and a bead around the stone.
  const upright = new THREE.Group()
  upright.applyMatrix4(FACE)
  world.scene.add(upright)
  const on = <T extends THREE.Object3D>(object: T, u: number, v: number, w = 0) => {
    object.position.set(u, v, w)
    upright.add(object)
    return object
  }
  const edge = SLATE.w / 2
  const low = SLATE.v - SLATE.h / 2
  const high = SLATE.v + SLATE.h / 2
  on(world.box(SLATE.w + 0.3, SLATE.h + 0.35, 0.05, backing, 0.01), 0, SLATE.v - 0.025, -0.05)
  on(world.box(SLATE.w + 0.04, SLATE.h + 0.04, 0.03, slate, 0.004), 0, SLATE.v, -0.015)
  for (const side of [-1, 1]) {
    on(world.box(0.15, SLATE.h + 0.35, 0.13, oakUp, 0.024), side * (edge + 0.075), SLATE.v - 0.025, -0.01)
    on(world.box(0.034, SLATE.h - 0.02, 0.05, oakUp, 0.014), side * (edge - 0.015), SLATE.v, 0.01)
  }
  on(world.box(SLATE.w, 0.15, 0.13, oak, 0.024), 0, high + 0.075, -0.01)
  on(world.box(SLATE.w, 0.2, 0.13, oak, 0.024), 0, low - 0.1, -0.01)
  on(world.box(SLATE.w, 0.034, 0.05, oak, 0.014), 0, high - 0.015, 0.01)
  on(world.box(SLATE.w, 0.034, 0.05, oak, 0.014), 0, low + 0.015, 0.01)

  // The ledge: a shelf with a lip along its front edge, on a strip under its back.
  on(world.box(SLATE.w + 0.2, 0.04, 0.2, oak, 0.012), 0, LEDGE_V - 0.02, 0.155)
  on(world.box(SLATE.w + 0.2, 0.024, 0.022, oak, 0.008), 0, LEDGE_V + 0.008, 0.245)
  on(world.box(SLATE.w, 0.036, 0.09, oak, 0.012), 0, LEDGE_V - 0.058, 0.1)

  // Sticks of chalk on the ledge: white and the three colours, one white stick broken in two, and a yellow stub.
  const STICKS: { u: number; w: number; length: number; yaw: number; color: string }[] = [
    { u: -0.98, w: 0.12, length: 0.17, yaw: 0.1, color: CHALK.white },
    { u: -0.72, w: 0.16, length: 0.13, yaw: -0.24, color: CHALK.yellow },
    { u: -0.5, w: 0.1, length: 0.15, yaw: 0.05, color: CHALK.blue },
    { u: -0.27, w: 0.15, length: 0.1, yaw: 0.34, color: CHALK.pink },
    { u: -0.03, w: 0.11, length: 0.075, yaw: 0.16, color: CHALK.white },
    { u: 0.065, w: 0.135, length: 0.05, yaw: -0.3, color: CHALK.white },
    { u: 0.3, w: 0.17, length: 0.04, yaw: 0.6, color: CHALK.yellow },
  ]
  // A stick is a unit long before its instance stretches it, with its ends worn round.
  const worn = [[0, -0.5], [0.011, -0.5], [0.0152, -0.46], [0.0146, 0.46], [0.0104, 0.5], [0, 0.5]].map(([x, y]) => new THREE.Vector2(x, y))
  const sticks = world.instances(new THREE.LatheGeometry(worn, 18).rotateZ(Math.PI / 2), stick, STICKS.length)
  const pose = new THREE.Object3D()
  const tint = new THREE.Color()
  STICKS.forEach((s, i) => {
    pose.position.set(s.u, LEDGE_V + 0.015, s.w)
    pose.rotation.set(0, s.yaw, 0)
    pose.scale.set(s.length, 1, 1)
    pose.updateMatrix()
    sticks.setMatrixAt(i, pose.matrix)
    sticks.setColorAt(i, tint.set(s.color))
  })
  pose.rotation.set(0, 0, 0)
  pose.scale.set(1, 1, 1)
  upright.add(sticks)

  // The pointer along the back of the ledge: a tapered maple rod with a brass ferrule, a knob, and a rubber tip.
  const pointer = on(new THREE.Group(), 0.86, LEDGE_V + 0.0115, 0.08)
  pointer.rotation.y = 0.014
  const rod = world.cylinder(0.006, 0.011, 1.3, world.surface({ color: '#dcbb8a', tone: '#b08a55', pattern: 'wood', scale: 3, grain: 1, roughness: 0.4, coat: 0.3 }), 16)
  rod.rotation.z = -Math.PI / 2
  const ferrule = world.cylinder(0.0122, 0.0122, 0.034, brass, 16)
  ferrule.rotation.z = -Math.PI / 2
  ferrule.position.x = -0.6
  const knob = world.mesh(new THREE.SphereGeometry(0.015, 16, 12), brass)
  knob.position.x = -0.655
  const tip = world.cylinder(0.0066, 0.0074, 0.04, world.surface({ color: '#1c1a19', roughness: 0.85 }), 12)
  tip.rotation.z = -Math.PI / 2
  tip.position.x = 0.668
  pointer.add(rod, ferrule, knob, tip)

  // The eraser: an oak grip over four strips of felt, grey with chalk.
  const eraser = new THREE.Group()
  upright.add(eraser)
  const gripWood = world.surface({ color: '#96643a', tone: '#5a391d', pattern: 'wood', scale: 4, roughness: 0.5, coat: 0.2, bump: 0.4 })
  const grip = world.box(0.25, 0.022, 0.078, gripWood, 0.008)
  grip.position.y = 0.02
  const cap = world.box(0.2, 0.01, 0.044, gripWood, 0.004)
  cap.position.y = 0.033
  const felt = world.instances(new THREE.BoxGeometry(0.272, 0.044, 0.0236), world.surface({ color: '#5b5e61', tone: '#d2cfc3', pattern: 'mottled', scale: 9, roughness: 1, bump: 0.6 }), 4)
  for (let i = 0; i < 4; i++) {
    pose.position.set(0, -0.013, (i - 1.5) * 0.0245)
    pose.updateMatrix()
    felt.setMatrixAt(i, pose.matrix)
    felt.setColorAt(i, tint.setScalar(i % 2 ? 0.62 : 1))
  }
  eraser.add(grip, cap, felt)
  /** Where the eraser rests before the arrival's wipe and after it, and its centre's v and w on the ledge. */
  const REST = { before: -1.4, after: 1.3, v: LEDGE_V + 0.035, w: 0.176 }

  // Print: the haze of old chalk and every word and numeral, painted once into the atlas. Chalk is drawn unlit in
  // its own colour, and the haze takes the lamp like the stone under it.
  const hazeMaterial = world.surface({ color: '#000000', map: atlas.texture, mapMode: 'decal', ink: '#c6cdd1', roughness: 1, decal: true })
  const printMaterial = world.surface({ color: '#000000', map: atlas.texture, mapMode: 'decal', ink: '#ffffff', style: 'flat', decal: true })
  const codeBlock = (lines: readonly string[], seed: number) => {
    const pad = 14
    const chars = Math.max(...lines.map((line) => line.length))
    return atlas.draw(Math.ceil(chars * CODE.px * 0.6) + pad * 2, lines.length * CODE.linePx, (g, w, h) => {
      const jitter = mulberry32(seed)
      lines.forEach((line, i) => chalked(g, line, pad, (i + 0.5) * CODE.linePx, CODE.px, FONT.mono, 600, jitter, w - pad * 2))
      rub(g, w, h, 0.45)
    })
  }
  /** A word or a line in the display face, starting a third of a letter in from the region's left edge. */
  const word = (text: string, px: number, weight = 600, family: string = FONT.display) => {
    const pad = Math.round(px * 0.3)
    return atlas.draw(Math.ceil(text.length * px * 0.62) + pad * 2, Math.ceil(px * 1.5), (g, w, h) => {
      chalked(g, text, pad, h / 2, px, family, weight, mulberry32(text.length * 131 + px), w - pad * 2)
      rub(g, w, h, px > 60 ? 0.5 : 0.36)
    })
  }
  /** A numeral or a short label centred in its region. */
  const glyph = (text: string, px: number, weight = 600, family: string = FONT.mono) => {
    return atlas.draw(Math.ceil(text.length * px * 0.62 + px * 0.6), Math.ceil(px * 1.4), (g, w, h) => {
      chalked(g, text, w / 2, h / 2, px, family, weight, mulberry32(text.charCodeAt(0) * 17 + text.length), w - 6, true)
      rub(g, w, h, 0.45)
    })
  }
  /** One pass of an eraser: a wide arc of dust that is densest along its middle. */
  const swipe = (g: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, bend: number, width: number, alpha: number) => {
    for (const share of [1, 0.7, 0.42]) {
      g.globalAlpha = alpha
      g.lineWidth = width * share
      g.beginPath()
      g.moveTo(x0, y0)
      g.quadraticCurveTo((x0 + x1) / 2 - (y1 - y0) * bend, (y0 + y1) / 2 + (x1 - x0) * bend, x1, y1)
      g.stroke()
    }
  }
  const searchBlock = codeBlock(SEARCH_CODE, 31)
  const bfsBlock = codeBlock(BFS_CODE, 32)
  const hazePrint = atlas.draw(640, 400, (g, w, h) => {
    const r = mulberry32(53)
    g.strokeStyle = '#fff'
    g.lineCap = 'round'
    for (let i = 0; i < 34; i++) {
      const x = 40 + r() * (w - 80)
      const y = 40 + r() * (h - 80)
      const reach = 70 + r() * 220
      const turn = (r() - 0.5) * 1.2
      swipe(g, x, y, x + Math.cos(turn) * reach, y + Math.sin(turn) * reach, (r() - 0.5) * 0.5, 20 + r() * 30, 0.007 + r() * 0.012)
    }
    // Dust gathers where the eraser does not reach: along the frame, and most of all above the ledge.
    const rims: [number, number, number, number, number][] = [[0, 0, 0, 36, 0.07], [0, h, 0, h - 64, 0.14], [0, 0, 36, 0, 0.07], [w, 0, w - 36, 0, 0.07]]
    g.globalAlpha = 1
    for (const [x0, y0, x1, y1, alpha] of rims) {
      const fade = g.createLinearGradient(x0, y0, x1, y1)
      fade.addColorStop(0, `rgba(255, 255, 255, ${alpha})`)
      fade.addColorStop(1, 'rgba(255, 255, 255, 0)')
      g.fillStyle = fade
      g.fillRect(0, 0, w, h)
    }
    rub(g, w, h, 0.4)
  })
  const sortBlock = codeBlock(SORT_CODE, 33)
  const smearPrint = atlas.draw(512, 264, (g, w, h) => {
    const r = mulberry32(97)
    g.strokeStyle = '#fff'
    g.lineCap = 'round'
    // Long passes across the board and shorter ones up and down, none of them reaching the region's edge.
    for (let i = 0; i < 40; i++) {
      const across = i % 3 !== 0
      const reach = across ? 110 + r() * 170 : 40 + r() * 60
      const turn = (across ? 0 : Math.PI / 2) + (r() - 0.5) * 0.7
      const x = 60 + r() * (w - 120)
      const y = 50 + r() * (h - 100)
      const dx = (Math.cos(turn) * reach) / 2
      const dy = (Math.sin(turn) * reach) / 2
      swipe(g, Math.max(44, x - dx), Math.max(44, y - dy), Math.min(w - 44, x + dx), Math.min(h - 44, y + dy), (r() - 0.5) * 0.4, 34 + r() * 30, 0.008 + r() * 0.01)
    }
    rub(g, w, h, 0.35)
  })
  const dustPrint = atlas.draw(640, 40, (g, w, h) => {
    const r = mulberry32(11)
    const fade = g.createLinearGradient(0, 0, 0, 16)
    fade.addColorStop(0, 'rgba(255, 255, 255, 0.16)')
    fade.addColorStop(1, 'rgba(255, 255, 255, 0)')
    g.fillStyle = fade
    g.fillRect(0, 0, w, h)
    g.fillStyle = '#fff'
    for (let i = 0; i < 1100; i++) {
      const size = 0.6 + r() * 1.7
      g.globalAlpha = 0.08 + r() * 0.34
      g.fillRect(r() * w, Math.pow(r(), 1.7) * (h - 3), size, size)
    }
  })
  const dust = world.bare(world.mesh(atlas.plane(dustPrint, SLATE.w - 0.04).rotateX(-Math.PI / 2), hazeMaterial))
  on(dust, 0, LEDGE_V + 0.0008, 0.152)
  dust.renderOrder = 5

  // The stone's low spots: a tile of specks in the slate's own colour over every chalk mark, lit like the slate, so
  // chalk skips the same spots whatever drew it. Far away the specks average to a thin veil.
  const pits = world.keep(new THREE.CanvasTexture((() => {
    const size = 256
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const g = canvas.getContext('2d', { willReadFrequently: true })
    if (!g) return canvas
    const r = mulberry32(2203)
    // Three lattices that wrap at the tile's edge: fine specks, clumps, and streaks along the slate's cleft.
    const clumps = Float32Array.from({ length: 32 * 32 }, () => r())
    const streaks = Float32Array.from({ length: 16 * 128 }, () => r())
    const image = g.createImageData(size, size)
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const cx = x / 8
        const cy = y / 8
        const fx = cx - Math.floor(cx)
        const fy = cy - Math.floor(cy)
        const at = (i: number, j: number) => clumps[((Math.floor(cy) + j) % 32) * 32 + ((Math.floor(cx) + i) % 32)]
        const clump = lerp(lerp(at(0, 0), at(1, 0), fx), lerp(at(0, 1), at(1, 1), fx), fy)
        const value = r() * 0.46 + clump * 0.3 + streaks[(y >> 1) * 16 + (x >> 4)] * 0.24
        image.data[(y * size + x) * 4 + 3] = 255 * (1 - smooth((value - 0.355) / 0.1))
      }
    }
    g.putImageData(image, 0, 0)
    return canvas
  })()))
  pits.wrapS = THREE.RepeatWrapping
  pits.wrapT = THREE.RepeatWrapping
  pits.anisotropy = 8
  // Its own material, since its texture repeat is set below and world.surface shares materials between equal
  // descriptions.
  const pitted = world.studio.surface({ color: '#000000', map: pits, mapMode: 'decal', ink: '#30383d', roughness: 0.78, decal: true })
  pitted.uniforms.uMapST.value.set(SLATE.w / 0.26, SLATE.h / 0.26, 0, 0)
  const stone = on(world.bare(world.mesh(new THREE.PlaneGeometry(SLATE.w - 0.03, SLATE.h - 0.03), pitted)), 0, SLATE.v, W_PITS)
  stone.renderOrder = 4

  // The haze lies over the chalk. What the arrival's wipe leaves behind is a second layer that fades in with it.
  const haze = on(world.bare(world.mesh(atlas.plane(hazePrint, SLATE.w - 0.04), hazeMaterial)), 0, SLATE.v, W_HAZE)
  haze.renderOrder = 5
  // The update fades the smear, so it cannot share the haze's material through world.surface.
  const smearMaterial = world.studio.surface({ color: '#000000', map: atlas.texture, mapMode: 'decal', ink: '#c6cdd1', roughness: 1, decal: true })
  const smear = on(world.bare(world.mesh(atlas.plane(smearPrint, 3.3), smearMaterial)), 0, 1.2, W_HAZE)
  smear.renderOrder = 6
  const print = createLetters(world, upright, 96, printMaterial, W_TEXT, 2)

  /** The erase line of each kind of wipe, as a u on the board. Chalk to its left is gone. */
  const sweeps = new Float32Array(4).fill(-Infinity)
  // The board's own chalk: the heading's underline, the marker beside the code, the tick, and the list's dashes.
  const marks = createChalk(world, upright, 72, 1, 5)
  const MARK_U = CODE.u - 0.09
  const marker = marks.seg(MARK_U, 0, MARK_U + 0.034, 0, { color: CHALK.yellow, width: 1.7, spread: 0.3, group: LESSON, level: 0 })
  marks.seg(MARK_U + 0.034, 0, MARK_U, 0, { color: CHALK.yellow, width: 1.7, spread: 0.3, group: LESSON, level: 0 })
  const TICK: Point[] = [[-1.52, 0.635], [-1.455, 0.55], [-1.31, 0.77]]
  const tick = marks.line(TICK, { color: CHALK.pink, width: 1.5, from: 1, to: 1.4, piece: 1, level: 0 })
  const LANGUAGE_NAMES = ['Python', 'C++', 'JavaScript']
  const languages = LANGUAGE_NAMES.map((name, i) => {
    const v = 0.775 - i * 0.15
    const dash = marks.line([[CODE.u, v - 0.004], [CODE.u + 0.06, v]], { group: LANGUAGES, piece: 1, level: 0 })
    return { dash, print: print.add(word(name, 56), CODE.u + 0.085, v, 0.155, { group: LANGUAGES }) }
  })

  /** Adds the print every lesson has: its heading with an underline, its code a line at a time, and its result. */
  const lessonPrint = (title: string, block: Region, text: readonly string[], caption: string) => {
    const lines = text.length
    const heading = print.add(word(title, 92), -1.56, 2.2, 0.3, { group: HEADING })
    const first = marks.count
    marks.line([[-1.5, 2.062], [-1.5 + title.length * 0.108, 2.072]], { group: HEADING, width: 1.1, level: 0 })
    const code = Array.from({ length: lines }, (_, i) => print.add(block, CODE.u - 14 * CODE_UNIT, CODE.v - i * CODE.line, CODE.line, { group: LESSON, band: [i / lines, (i + 1) / lines] }))
    const result = print.add(word(caption, 44), -1.3, 0.64, 0.135, { group: LESSON })
    const ends = text.map((line) => CODE.u + (line.length + 1) * CODE.px * 0.6 * CODE_UNIT)
    return { title: heading, rule: [first, marks.count - first] as const, code, ends, caption: result, prints: [heading, ...code, result] }
  }

  // Bubble sort: six bars on a baseline. Each bar is drawn three times over, in white, yellow, and blue chalk. The
  // yellow copy shows while the sort compares the bar, and the blue one once the bar is in its sorted place.
  const sortLesson = ((): Lesson => {
    const { steps, result } = bubbleSteps(SORT_INPUT)
    const n = SORT_INPUT.length
    const S = steps.length
    const main = createChalk(world, upright, 150, 1, 21)
    const ghost = createChalk(world, upright, 60, 0.3, 22)
    const X0 = -1.395
    const PITCH = 0.23
    const HALF = 0.072
    const BASE = 1.03
    const UNIT = 0.125
    const FILLS = [-0.047, 0, 0.047]
    const slot = (p: number) => X0 + p * PITCH
    const lean = SORT_INPUT.map(() => (random() - 0.5) * 0.012)
    /** Lays a bar's six segments from `first`: its left side, top, right side, and three strokes of fill. */
    const lay = (chalk: Chalk, first: number, id: number, x: number, lift: number) => {
      const top = BASE + SORT_INPUT[id] * UNIT + lift
      const off = lean[id]
      chalk.put(first, x - HALF, BASE + lift, x - HALF + off, top)
      chalk.put(first + 1, x - HALF + off, top, x + HALF + off, top + off)
      chalk.put(first + 2, x + HALF, BASE + lift, x + HALF + off, top + off)
      for (let k = 0; k < 3; k++) chalk.put(first + 3 + k, x + FILLS[k], BASE + lift + 0.032, x + FILLS[k] + off, top - 0.03)
    }
    /** Appends a bar at its first place. `t0` is when the chalk starts it, or -1 for a bar that is always drawn. */
    const bar = (chalk: Chalk, id: number, color: string, t0: number, level: number) => {
      const timed = t0 >= 0
      const at = (a: number, b: number) => (timed ? { from: t0 + a, to: t0 + b } : {})
      const first = chalk.seg(0, 0, 0, 0, { color, group: LESSON, level, ...at(0, 0.03) })
      chalk.seg(0, 0, 0, 0, { color, group: LESSON, level, ...at(0.03, 0.045) })
      chalk.seg(0, 0, 0, 0, { color, group: LESSON, level, ...at(0.045, 0.07) })
      for (let k = 0; k < 3; k++) chalk.seg(0, 0, 0, 0, { color, group: LESSON, level, spread: 2.2, alpha: 0.62, ...at(0.07 + k * 0.02, 0.09 + k * 0.02) })
      lay(chalk, first, id, slot(id), 0)
      return first
    }
    const started = (id: number) => 0.16 + id * 0.135
    for (const chalk of [main, ghost]) chalk.line([[X0 - 0.15, BASE - 0.005], [slot(n - 1) + 0.15, BASE]], { group: LESSON, ...(chalk === main ? { from: 0.02, to: 0.16 } : {}) })
    SORT_INPUT.forEach((_, id) => bar(ghost, id, CHALK.white, -1, 1))
    const white = SORT_INPUT.map((_, id) => bar(main, id, CHALK.white, started(id), 1))
    const yellow = SORT_INPUT.map((_, id) => bar(main, id, CHALK.yellow, -1, 0))
    const blue = SORT_INPUT.map((_, id) => bar(main, id, CHALK.blue, -1, 0))
    const digits = SORT_INPUT.map((value, id) => print.add(glyph(String(value), 46), slot(id), BASE - 0.09, 0.105, { centre: true, group: LESSON }))
    const placed = new Float32Array(n * 2).fill(NaN)
    const paired = (k: number, id: number) => steps[k].before[steps[k].j] === id || steps[k].before[steps[k].j + 1] === id
    const common = lessonPrint('Bubble sort', sortBlock, SORT_CODE, `sorted: ${result.join(' ')}`)
    return {
      main,
      ghost,
      length: S + 0.6,
      showcase: 9.22,
      anchor: [-0.82, 1.9],
      ...common,
      prints: [...common.prints, ...digits],
      pose(draw, step) {
        main.ink.reveal(draw)
        const k = Math.min(S - 1, Math.floor(step))
        const f = Math.min(1, step - k)
        const st = steps[k]
        const slide = st.swap ? glide(f, 0.3, 0.85) : 0
        const finish = ramp(step, S, S + 0.45)
        for (let p = 0; p < n; p++) {
          const id = st.before[p]
          // A swapping pair slides past each other, and the bar that travels right lifts over the other.
          let x = slot(p)
          let lift = 0
          if (st.swap && p === st.j) {
            x = lerp(slot(p), slot(p + 1), slide)
            lift = 0.06 * Math.sin(Math.PI * slide)
          } else if (st.swap && p === st.j + 1) x = lerp(slot(p), slot(p - 1), slide)
          // A bar the next comparison shares stays yellow between the two.
          let looked = 0
          if (p === st.j || p === st.j + 1) {
            const rise = k > 0 && paired(k - 1, id) ? 1 : ramp(f, 0, 0.12)
            const fall = k < S - 1 && paired(k + 1, id) ? 1 : 1 - ramp(f, 0.88, 1)
            looked = Math.min(rise, fall)
          }
          let done = p >= n - st.sorted ? 1 : 0
          if (st.last && id === st.after[n - 1 - st.sorted]) done = ramp(f, 0.86, 1)
          done = Math.max(done, finish)
          if (placed[id * 2] !== x || placed[id * 2 + 1] !== lift) {
            placed[id * 2] = x
            placed[id * 2 + 1] = lift
            lay(main, white[id], id, x, lift)
            lay(main, yellow[id], id, x, lift)
            lay(main, blue[id], id, x, lift)
            print.place(digits[id], x, BASE - 0.09)
          }
          main.set(white[id], 6, 1 - 0.9 * Math.max(looked, done))
          main.set(yellow[id], 6, looked * (1 - done))
          main.set(blue[id], 6, done)
          print.show(digits[id], ramp(draw, started(id) + 0.09, started(id) + 0.13))
          shade(print, digits[id], looked, done)
        }
      },
      line(step) {
        if (step >= S) return lerp(steps[S - 1].swap ? 5 : 4, 6, glide(step - S, 0, 0.4))
        const k = Math.floor(step)
        const f = step - k
        const line = lerp(k > 0 && steps[k - 1].swap ? 5 : 4, 4, glide(f, 0, 0.12))
        return steps[k].swap ? lerp(line, 5, glide(f, 0.22, 0.34)) : line
      },
    }
  })()

  // Breadth-first search: seven nodes and eight edges. After the drawing itself, the chalk's reveal clock holds the
  // run: each visit rings its node and then traces an edge to every neighbour it finds.
  const bfsLesson = ((): Lesson => {
    const { visits, order } = bfsVisits(GRAPH, 'A')
    const S = visits.length
    const main = createChalk(world, upright, 520, 1, 23)
    const ghost = createChalk(world, upright, 170, 0.3, 24)
    const R = 0.085
    const RING = 16
    const AT: Readonly<Record<string, Point>> = { A: [-1.42, 1.42], B: [-1.02, 1.72], C: [-1.02, 1.12], D: [-0.58, 1.84], E: [-0.58, 1.42], F: [-0.58, 1.0], G: [-0.16, 1.22] }
    const names = Object.keys(GRAPH)
    /** A hand-drawn circle around a node: a little taller or flatter than round, starting at `turn`. */
    const ring = (name: string, radius: number, turn: number): Point[] => Array.from({ length: RING }, (_, i) => {
      const angle = turn + (i / RING) * Math.PI * 2
      return [AT[name][0] + Math.cos(angle) * radius, AT[name][1] + Math.sin(angle) * radius * (1 + 0.06 * Math.sin(turn * 3))]
    })
    /** The edge from a to b, stopping short of both circles. */
    const link = (a: string, b: string): Point[] => {
      const [ax, ay] = AT[a]
      const [bx, by] = AT[b]
      const reach = Math.hypot(bx - ax, by - ay)
      const gap = (R + 0.014) / reach
      return [[lerp(ax, bx, gap), lerp(ay, by, gap)], [lerp(bx, ax, gap), lerp(by, ay, gap)]]
    }
    const edges: [string, string][] = []
    for (const a of names) for (const b of GRAPH[a]) if (a < b) edges.push([a, b])
    const circled = (i: number) => 0.5 + i * 0.065
    for (const chalk of [main, ghost]) {
      const timed = chalk === main
      edges.forEach(([a, b], i) => chalk.line(link(a, b), { group: LESSON, ...(timed ? { from: 0.03 + i * 0.055, to: 0.075 + i * 0.055 } : {}) }))
      names.forEach((name, i) => chalk.line(ring(name, R, 0.6 + i), { closed: true, piece: 1, group: LESSON, ...(timed ? { from: circled(i), to: circled(i) + 0.06 } : {}) }))
    }
    // A visit's ring is drawn twice on the same path: in blue, which stays, and in yellow over it while the node is
    // the one being expanded.
    const found = (k: number, q: number) => k + 0.36 + (q * 0.5) / visits[k].found.length
    visits.forEach(({ node, found: next }, k) => {
      main.line(ring(node, R + 0.032, 1.4 + k), { closed: true, piece: 1, color: CHALK.blue, width: 1.15, group: LESSON, from: 1.02 + k, to: 1.3 + k })
      next.forEach((name, q) => main.line(link(node, name), { color: CHALK.blue, width: 1.5, group: LESSON, from: 1 + found(k, q), to: 1 + found(k, q + 0.9) }))
    })
    const current = visits.map(({ node }, k) => main.line(ring(node, R + 0.032, 1.4 + k), { closed: true, piece: 1, color: CHALK.yellow, width: 1.15, group: LESSON, from: 1.02 + k, to: 1.3 + k }))
    const letters = names.map((name) => print.add(glyph(name, 50, 600, FONT.display), AT[name][0], AT[name][1], 0.115, { centre: true, group: LESSON }))
    /** Where each node's visit number sits, clear of its edges. */
    const NUMBER: Readonly<Record<string, Point>> = { A: [-0.13, 0.13], B: [-0.03, 0.17], C: [-0.03, -0.17], D: [0.17, 0.03], E: [0.03, 0.17], F: [0.15, -0.1], G: [0.17, 0.03] }
    const orders = visits.map(({ node }, k) => print.add(glyph(String(k + 1), 34), AT[node][0] + NUMBER[node][0], AT[node][1] + NUMBER[node][1], 0.08, { centre: true, group: LESSON, color: BLUE }))
    /** Per node, the step at which the search first sees it, and the visit that expands it. */
    const queued = names.map((name) => {
      for (let k = 0; k < S; k++) {
        const q = visits[k].found.indexOf(name)
        if (q >= 0) return found(k, q + 0.9)
      }
      return 0
    })
    const visited = names.map((name) => visits.findIndex((visit) => visit.node === name))
    const closes = visits.map((visit) => (visit.found.length > 0 ? 8 : 6))
    const common = lessonPrint('Breadth-first search', bfsBlock, BFS_CODE, `order: ${order.join(' ')}`)
    return {
      main,
      ghost,
      length: S + 0.5,
      showcase: 2.62,
      anchor: [-0.8, 1.93],
      ...common,
      prints: [...common.prints, ...letters, ...orders],
      pose(draw, step) {
        main.ink.reveal(draw < 1 ? draw : 1 + step)
        const k = Math.min(S - 1, Math.floor(step))
        const f = Math.min(1, step - k)
        for (let i = 0; i < S; i++) {
          main.set(current[i], RING, i < k ? 0 : i === k ? 1 - ramp(f, 0.86, 1) : 1)
          print.show(orders[i], ramp(step, i + 0.3, i + 0.42))
        }
        for (let i = 0; i < names.length; i++) {
          print.show(letters[i], ramp(draw, circled(i) + 0.05, circled(i) + 0.09))
          shade(print, letters[i], ramp(step, queued[i], queued[i] + 0.1), ramp(step, visited[i] + 0.86, visited[i] + 1))
        }
      },
      line(step) {
        if (step >= S) return lerp(closes[S - 1], 9, glide(step - S, 0, 0.4))
        const k = Math.floor(step)
        const f = step - k
        return lerp(lerp(k > 0 ? closes[k - 1] : 3, 4, glide(f, 0, 0.12)), closes[k], glide(f, 0.3, 0.45))
      },
    }
  })()

  // Binary search: nine numbered cells. Two brackets hold the low and high bounds, an arrow marks the middle, and
  // each probe moves one bracket past the cells it rules out.
  const searchLesson = ((): Lesson => {
    const { probes, found } = searchProbes(SEARCH_INPUT, SEARCH_TARGET)
    const S = probes.length
    const n = SEARCH_INPUT.length
    const main = createChalk(world, upright, 110, 1, 25)
    const ghost = createChalk(world, upright, 40, 0.3, 26)
    const CELL = 0.16
    const LEFT = -1.54
    const LOW = 1.35
    const HIGH = 1.56
    const MID_V = (LOW + HIGH) / 2
    const centre = (i: number) => LEFT + (i + 0.5) * CELL
    const boxed = (i: number) => 0.04 + i * 0.07
    const cells: number[] = []
    for (const chalk of [main, ghost]) {
      const timed = chalk === main
      const at = (t: number) => (timed ? { from: t, to: t + 0.02 } : {})
      for (let i = 0; i < n; i++) {
        const x = LEFT + i * CELL
        const first = chalk.seg(x, LOW, x, HIGH, { group: LESSON, ...at(boxed(i)) })
        chalk.seg(x, HIGH, x + CELL, HIGH, { group: LESSON, ...at(boxed(i) + 0.02) })
        chalk.seg(x, LOW, x + CELL, LOW, { group: LESSON, ...at(boxed(i) + 0.04) })
        if (timed) cells.push(first)
      }
      chalk.seg(LEFT + n * CELL, LOW, LEFT + n * CELL, HIGH, { group: LESSON, ...at(boxed(n)) })
    }
    const lowBracket = main.seg(0, 0, 0, 0, { group: LESSON, width: 1.5, from: 0.72, to: 0.74 })
    main.seg(0, 0, 0, 0, { group: LESSON, width: 1.5, from: 0.74, to: 0.78 })
    main.seg(0, 0, 0, 0, { group: LESSON, width: 1.5, from: 0.78, to: 0.8 })
    const highBracket = main.seg(0, 0, 0, 0, { group: LESSON, width: 1.5, from: 0.8, to: 0.82 })
    main.seg(0, 0, 0, 0, { group: LESSON, width: 1.5, from: 0.82, to: 0.86 })
    main.seg(0, 0, 0, 0, { group: LESSON, width: 1.5, from: 0.86, to: 0.88 })
    /** Lays a bracket at x, its arms reaching toward `side`. */
    const bracket = (first: number, x: number, side: number) => {
      main.put(first, x + side * 0.036, HIGH + 0.036, x, HIGH + 0.036)
      main.put(first + 1, x, HIGH + 0.036, x, LOW - 0.036)
      main.put(first + 2, x, LOW - 0.036, x + side * 0.036, LOW - 0.036)
    }
    const arrow = main.seg(0, 0, 0, 0, { group: LESSON, color: CHALK.yellow, width: 1.2, level: 0 })
    main.seg(0, 0, 0, 0, { group: LESSON, color: CHALK.yellow, width: 1.2, level: 0 })
    main.seg(0, 0, 0, 0, { group: LESSON, color: CHALK.yellow, width: 1.2, level: 0 })
    const box = main.seg(0, 0, 0, 0, { group: LESSON, color: CHALK.yellow, width: 1.35, level: 0 })
    for (let k = 0; k < 3; k++) main.seg(0, 0, 0, 0, { group: LESSON, color: CHALK.yellow, width: 1.35, level: 0 })
    // The loop around the found cell is drawn on the reveal clock, late in the last probe.
    if (found >= 0) {
      const loop: Point[] = Array.from({ length: 20 }, (_, i) => {
        const angle = 2.2 + (i / 20) * Math.PI * 2
        return [centre(found) + Math.cos(angle) * 0.122, MID_V + Math.sin(angle) * 0.165]
      })
      main.line(loop, { closed: true, piece: 1, group: LESSON, color: CHALK.pink, width: 1.4, from: S + 0.48, to: S + 0.84 })
    }
    const values = SEARCH_INPUT.map((value, i) => print.add(glyph(String(value), 44), centre(i), MID_V, 0.1, { centre: true, group: LESSON }))
    const indices = SEARCH_INPUT.map((_, i) => print.add(glyph(String(i), 30), centre(i), LOW - 0.068, 0.062, { centre: true, group: LESSON }))
    const lowLabel = print.add(glyph('lo', 36), 0, 1.185, 0.085, { centre: true, group: LESSON })
    const highLabel = print.add(glyph('hi', 36), 0, 1.185, 0.085, { centre: true, group: LESSON })
    const midLabel = print.add(glyph('mid', 36), 0, 1.8, 0.085, { centre: true, group: LESSON, color: YELLOW })
    const target = print.add(word(`target = ${SEARCH_TARGET}`, 44, 600, FONT.mono), LEFT - 0.03, 0.99, 0.125, { group: LESSON })
    const compared = probes.map(({ mid, sign }) => print.add(glyph(`${SEARCH_INPUT[mid]} ${sign < 0 ? '<' : sign > 0 ? '>' : '='} ${SEARCH_TARGET}`, 36), centre(mid), 1.9, 0.085, { centre: true, group: LESSON }))
    /** Per cell, the probe that looked at it and ruled it out, or -1. */
    const probed = SEARCH_INPUT.map((_, i) => probes.findIndex((probe) => probe.mid === i && probe.sign !== 0))
    const closes = probes.map(({ sign }) => (sign === 0 ? 5 : sign < 0 ? 7 : 9))
    const common = lessonPrint('Binary search', searchBlock, SEARCH_CODE, found >= 0 ? `found ${SEARCH_TARGET} at index ${found}` : `${SEARCH_TARGET} is not in the list`)
    return {
      main,
      ghost,
      length: S + 0.3,
      showcase: 1.47,
      anchor: [centre(n - 1), HIGH + 0.02],
      ...common,
      prints: [...common.prints, ...values, ...indices, lowLabel, highLabel, midLabel, target, ...compared],
      pose(draw, step) {
        main.ink.reveal(draw < 1 ? draw : 1 + step)
        const k = Math.min(S - 1, Math.floor(step))
        const f = Math.min(1, step - k)
        const probe = probes[k]
        // The bound a probe moves slides past the cells it rules out, late in the probe.
        const move = glide(f, 0.55, 0.9)
        const lo = probe.sign < 0 ? lerp(probe.lo, probe.mid + 1, move) : probe.lo
        const hi = probe.sign > 0 ? lerp(probe.hi, probe.mid - 1, move) : probe.hi
        const x = lerp(centre(k > 0 ? probes[k - 1].mid : probe.mid), centre(probe.mid), glide(f, 0, 0.3))
        const began = ramp(step, 0, 0.12)
        const hit = found >= 0 ? ramp(step, S - 0.5, S - 0.25) : 0
        const lowX = LEFT + lo * CELL - 0.016
        const highX = LEFT + (hi + 1) * CELL + 0.016
        bracket(lowBracket, lowX, 1)
        bracket(highBracket, highX, -1)
        print.place(lowLabel, lowX + 0.035, 1.185)
        print.place(highLabel, highX - 0.035, 1.185)
        print.show(lowLabel, ramp(draw, 0.8, 0.86))
        print.show(highLabel, ramp(draw, 0.88, 0.94))
        print.show(target, ramp(draw, 0.9, 1))
        main.put(arrow, x, 1.75, x, 1.612)
        main.put(arrow + 1, x - 0.03, 1.65, x, 1.606)
        main.put(arrow + 2, x + 0.03, 1.65, x, 1.606)
        main.set(arrow, 3, began)
        main.put(box, x - CELL / 2, LOW, x - CELL / 2, HIGH)
        main.put(box + 1, x - CELL / 2, HIGH, x + CELL / 2, HIGH)
        main.put(box + 2, x + CELL / 2, HIGH, x + CELL / 2, LOW)
        main.put(box + 3, x + CELL / 2, LOW, x - CELL / 2, LOW)
        main.set(box, 4, began * (1 - hit))
        print.place(midLabel, x, 1.8)
        print.show(midLabel, ramp(step, 0.02, 0.14))
        for (let i = 0; i < S; i++) print.show(compared[i], i !== k ? 0 : Math.min(ramp(f, 0.3, 0.45), i === S - 1 ? 1 : 1 - ramp(f, 0.93, 1)))
        for (let i = 0; i < n; i++) {
          const out = Math.max(clamp01(lo - i), clamp01(i - hi))
          const seen = probed[i] >= 0 ? ramp(step, probed[i] + 0.55, probed[i] + 0.9) : 0
          const looked = i === probe.mid ? glide(f, 0.18, 0.34) : 0
          print.show(values[i], ramp(draw, boxed(i) + 0.05, boxed(i) + 0.09))
          print.show(indices[i], ramp(draw, boxed(i) + 0.06, boxed(i) + 0.1))
          shade(print, values[i], looked, seen, i === found ? hit : 0, out * (1 - 0.5 * seen))
          shade(print, indices[i], 0, 0, 0, 0.45 + 0.4 * out)
          main.set(cells[i], 3, 1 - 0.62 * out)
        }
      },
      line(step) {
        if (step >= S) return closes[S - 1]
        const k = Math.floor(step)
        const f = step - k
        const line = lerp(lerp(k > 0 ? closes[k - 1] : 2, 3, glide(f, 0, 0.12)), 4, glide(f, 0.3, 0.42))
        return lerp(line, closes[k], glide(f, 0.52, 0.66))
      },
    }
  })()

  // State the visitor changes: the algorithm on the board. A choice wipes the lesson and then redraws the new one.
  const lessons: Readonly<Record<string, Lesson>> = { sort: sortLesson, bfs: bfsLesson, search: searchLesson }
  let chosen = 'sort'
  let shown = 'sort'
  let wiping = 0
  let redraw = 1
  const hide = (lesson: Lesson) => {
    lesson.main.ink.mesh.visible = false
    lesson.ghost.ink.mesh.visible = false
    for (const index of lesson.prints) print.show(index, 0)
    marks.set(lesson.rule[0], lesson.rule[1], 0)
  }
  hide(bfsLesson)
  hide(searchLesson)
  /** The u a wipe's erase line has reached, for a pass of 0 to 1 across the slate. */
  const lineOf = (pass: number) => lerp(-1.6, edge + BAND + 0.05, pass)
  const anchorDiagram = new THREE.Vector3()
  const anchorCode = new THREE.Vector3()
  const anchorTick = new THREE.Vector3(...board(-1.38, 0.68, 0.01))
  const anchorLanguages = new THREE.Vector3(...board(CODE.u + 0.32, 0.8, 0.01))

  return world.finish((state) => {
    const { frame } = state
    const journey = frame.mode === 'journey'
    const arrival = state.act('arrival')
    const work = state.act('work')
    const impact = state.act('impact')

    // A choice runs on the clock: the wipe crosses the board, the lessons change places, and the new one is drawn.
    if (chosen !== shown) {
      wiping = Math.min(1, wiping + frame.dt / 0.5)
      if (wiping >= 1) {
        hide(lessons[shown])
        shown = chosen
        wiping = 0
        redraw = 0
      }
      state.busy = true
    } else if (wiping > 0) {
      wiping = Math.max(0, wiping - frame.dt / 0.3)
      state.busy = true
    } else if (redraw < 1) {
      redraw = Math.min(1, redraw + frame.dt / 0.9)
      state.busy = true
    }
    const lesson = lessons[shown]
    lesson.main.ink.mesh.visible = true
    lesson.ghost.ink.mesh.visible = true

    // Until the arrival's wipe has crossed it, the board holds the lesson as a row shows it. After the wipe it
    // holds what the work and impact acts have drawn so far.
    const old = !journey || (work <= 0 && arrival < 0.54)
    const lifted = journey ? glide(arrival, 0.04, 0.13) : 0
    const pass = journey ? glide(arrival, 0.12, 0.5) : 0
    const landed = journey ? glide(arrival, 0.5, 0.59) : 0
    const arrivalLine = old && pass > 0 ? lineOf(pass) : -Infinity
    const choiceLine = wiping > 0 ? lineOf(smooth(wiping)) : -Infinity
    sweeps[LESSON] = Math.max(arrivalLine, choiceLine)
    sweeps[HEADING] = choiceLine
    sweeps[LANGUAGES] = arrivalLine

    // The eraser lifts off the left of the ledge, scrubs up and down just behind the erase line, and comes to rest
    // on the right of the ledge.
    const along = Math.min(1.5, Math.max(-1.5, lineOf(pass) - 0.15))
    const scrub = 1.2 - 0.68 * Math.cos(pass * Math.PI * 8)
    const flat = lifted * (1 - landed)
    const leaving = landed > 0 ? landed : 1 - lifted
    const rest = landed > 0 ? REST.after : REST.before
    eraser.position.set(lerp(along, rest, leaving), lerp(scrub, REST.v, leaving), lerp(0.04, REST.w, leaving) + 0.12 * Math.sin(Math.PI * leaving))
    eraser.rotation.set((flat * Math.PI) / 2, 0.07 * (1 - flat), 0.2 * Math.sin(pass * Math.PI * 8) * flat)
    smearMaterial.uniforms.uOpacity.value = old ? pass : 1
    smear.visible = !old || pass > 0

    // The lesson: its drawing, its steps, and its code, each held back while a new choice is still being drawn.
    const quick = smooth(ramp(redraw, 0.5, 1))
    const draw = Math.min(old ? 1 : ramp(work, 0.03, 0.2), smooth(ramp(redraw, 0, 0.5)))
    const written = Math.min(old ? 1 : ramp(work, 0.05, 0.3), ramp(redraw, 0.08, 0.6))
    const run = old ? lesson.showcase : lesson.length * ramp(work, 0.24, 0.84)
    const step = run * quick
    lesson.pose(draw, step)
    lesson.ghost.ink.opacity(0.3 * (old ? 1 : (1 - draw) * smooth(ramp(redraw, 0, 0.3))))
    print.show(lesson.title, ramp(redraw, 0, 0.3))
    marks.set(lesson.rule[0], lesson.rule[1], ramp(redraw, 0.26, 0.4))

    // The code is written a line at a time. The marker and a yellow tint follow the line that runs.
    const lines = lesson.code.length
    const running = lesson.line(step)
    const marked = (old ? 1 : ramp(run, 0, 0.15)) * quick
    for (let i = 0; i < lines; i++) {
      print.show(lesson.code[i], clamp01(written * lines - i))
      shade(print, lesson.code[i], clamp01(1 - Math.abs(running - i)) * marked * 0.9, 0)
    }
    const markV = CODE.v - running * CODE.line
    marks.put(marker, MARK_U, markV + 0.03, MARK_U + 0.04, markV)
    marks.put(marker + 1, MARK_U + 0.04, markV, MARK_U, markV - 0.03)
    marks.set(marker, 2, marked)

    // The close: a tick beside the result, then the three languages down the lower board.
    marks.ink.reveal(1 + 0.45 * ramp(impact, 0.14, 0.26))
    marks.set(tick, 2, old ? 0 : 1)
    print.show(lesson.caption, old ? 0 : ramp(impact, 0.2, 0.36))
    for (let i = 0; i < languages.length; i++) {
      const named = old ? 1 : ramp(impact, 0.6 + i * 0.085, 0.69 + i * 0.085)
      print.show(languages[i].print, named)
      marks.set(languages[i].dash, 1, ramp(named, 0, 0.2))
    }

    lesson.main.flush(sweeps)
    lesson.ghost.flush(sweeps, old)
    marks.flush(sweeps)
    print.flush(sweeps)

    world.anchors.set('diagram', anchorDiagram.set(lesson.anchor[0], lesson.anchor[1], 0.01).applyMatrix4(FACE))
    // The code's callout lands at the end of the line that runs, so its leader does not cross the code.
    const above = Math.min(lines - 1, Math.max(0, Math.floor(running)))
    const reached = lerp(lesson.ends[above], lesson.ends[Math.min(lines - 1, above + 1)], clamp01(running - above))
    world.anchors.set('code', anchorCode.set(reached, markV, 0.01).applyMatrix4(FACE))
    world.anchors.set('tick', anchorTick)
    world.anchors.set('languages', anchorLanguages)
  }, {
    command(name, value) {
      if (name === 'algorithm' && (value === 'sort' || value === 'bfs' || value === 'search')) chosen = value
    },
  })
}

export default scene
