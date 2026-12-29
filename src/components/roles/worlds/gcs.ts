/**
 * The Game Creation Society world: one round of the local multiplayer game, drawn as a cel-shaded comic panel.
 * A white card stands behind a white floor card, and the arena is inked on them: three chunky platforms, yellow
 * grapple rings on posts, a scoreboard post, and two players who each leave a ribbon of trail behind them.
 *
 * In a row both players stand ready with the first stretch of their trails behind them. On the journey page the
 * arrival walks them to their marks. The work act fires the active player's grapple line to the high ring, swings
 * the player across the arena while the trail follows the arc, and then has the other player throw a tether that
 * pulls taut between the two. The last act runs the other player into the active player's trail. The starburst,
 * the knockout, and the round marker all follow one ramp of the scroll, so they land together. Every pose is a
 * function of the scroll, except the short hop the two players make when the visitor picks the other one as the
 * active player.
 */
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { approach, easeOut, glide, lerp, linear, ramp, seat, smooth } from '../worldkit/math'
import { FONT } from '../worldkit/text'
import type { Shot } from '../worldkit/rig'
import { createWorld } from '../worldkit/world'
import type { IslandFactory } from '../types'

type Point = [number, number]
const TAU = Math.PI * 2

/** The panel's colours. Each pair is a lit tone and the tone its halftone shadow prints in. */
const INK = '#120a1e'
const CYAN = ['#22eaff', '#2642df'] as const
const MAGENTA = ['#ff40b9', '#85117f'] as const
const YELLOW = ['#ffdd26', '#ff5919'] as const
const PAPER = ['#fff6dd', '#aa88ff'] as const
const VIOLET = ['#3a1c94', '#1b0b4e'] as const
const RAYS = ['#5a2fdc', '#7046f5'] as const
const FLOOR = '#8560ff'

/** The cards: half their width, the wall's front face and top, the floor's front edge, and the white gutter. */
const HALF = 2.85
const WALL_Z = -1.25
const WALL_TOP = 3.55
const FRONT = 1.2
const GUTTER = 0.14
/** The plane the round is played in, and a standing player's centre above the ground. */
const PLAY_Z = 0.2
const HC = 0.33
/** The platforms, by their footprint and the height of their top. */
const LEFT = { x0: -2.5, x1: -1.3, z0: -0.4, z1: 0.6, top: 1.38 }
const CENTRE = { x0: -0.9, x1: 0.7, z0: -0.3, z1: 0.7, top: 0.4 }
const RIGHT = { x0: 1.05, x1: 2.6, z0: -0.4, z1: 0.6, top: 0.75 }
/** The high ring: its radius, the point the rope swings from, and the rope's length. */
const RING = 0.22
const HANG = RING * 2
const PIVOT = { x: -0.1, y: 2.95 }
const ROPE = 1.55
const RING_TOP = new THREE.Vector3(PIVOT.x, PIVOT.y + HANG, PLAY_Z)
/** The rope's angle from straight down where the swing starts and where the player lets go. */
const SWING_FROM = -Math.asin(1.05 / ROPE)
const SWING_TO = (35 * Math.PI) / 180
/** The high ring's post, the height of the scoreboard's middle, and its two lamps, one per player. */
const POST_X = -1.1
const BOARD_Y = 2.53
const LAMPS = [new THREE.Vector3(2.04, BOARD_Y + 0.04, -0.69), new THREE.Vector3(2.52, BOARD_Y + 0.04, -0.69)]

/** A trail's radius, the sides of its tube, and the spacing of its rings along the path. */
const TRAIL = 0.055
const SIDES = 10
const STEP = 0.025
/** Segments in the tether, and the speed lines: how many, and the segments in each. */
const TETHER = 14
const STREAKS = 4
const STREAK_PARTS = 4
/** The impact act's progress at which the other player touches the trail. */
const HIT = 0.42

const shot = (at: [number, number, number], span: [number, number], yaw: number, pitch: number): Shot => ({ at, span, yaw, pitch, pool: 2.4 })
const HOME = shot([0, 1.69, 0], [6.6, 5.1], -0.42, 0.26)
const KNOTS = [
  { t: 0, shot: HOME },
  { t: 0.62, shot: shot([-0.7, 1.7, 0.1], [4.6, 3.6], -0.3, 0.2) },
  { t: 1.12, shot: shot([-0.8, 2.25, 0.2], [3.0, 2.5], -0.18, 0.1) },
  { t: 1.33, shot: shot([-0.1, 1.75, 0.2], [3.3, 2.9], 0, 0.06) },
  { t: 1.56, shot: shot([0.9, 1.5, 0.2], [3.6, 2.6], 0.18, 0.1) },
  { t: 1.86, shot: shot([1.0, 1.25, 0.2], [3.5, 2.5], 0.26, 0.12) },
  { t: 2.04, shot: shot([1.05, 1.22, 0.2], [3.4, 2.4], 0.3, 0.12) },
  { t: 2.3, shot: shot([1.2, 1.3, 0.2], [2.9, 2.2], 0.2, 0.09) },
  { t: 2.47, shot: shot([1.8, 1.8, 0.2], [2.4, 2.4], 0.08, 0.06) },
  { t: 2.7, shot: shot([1.8, 1.82, 0.1], [2.6, 2.5], -0.06, 0.1) },
  { t: 3, shot: shot([1.2, 1.7, 0], [4.0, 3.2], -0.2, 0.16) },
] as const

/** Rises from 0 to 1 between `a` and `b`, and falls back to 0 by `c`. */
const bump = (t: number, a: number, b: number, c: number) => smooth(ramp(t, a, b)) * (1 - smooth(ramp(t, b, c)))

/** A geometry as loose triangles with only the attributes every merged part has. */
function loose(geometry: THREE.BufferGeometry) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry
  for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name)
  return g
}

/**
 * Flat art on one plane: convex polygons, discs, and rings, each in its own colour, built into one geometry whose
 * vertex colours a white surface takes. `place` maps a point of the plane and a lift off it to world space.
 */
function createArt(place: (u: number, v: number, lift: number) => [number, number, number], normal: readonly [number, number, number]) {
  const position: number[] = []
  const color: number[] = []
  const n = new THREE.Vector3(...normal)
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const c = new THREE.Vector3()
  const ab = new THREE.Vector3()
  const ac = new THREE.Vector3()
  const art = {
    poly(points: Point[], hex: string, lift: number) {
      const rgb = linear(hex)
      for (let i = 1; i < points.length - 1; i++) {
        a.set(...place(points[0][0], points[0][1], lift))
        b.set(...place(points[i][0], points[i][1], lift))
        c.set(...place(points[i + 1][0], points[i + 1][1], lift))
        // Every triangle is wound to face along the plane's normal.
        const front = ab.subVectors(b, a).cross(ac.subVectors(c, a)).dot(n) >= 0
        for (const corner of front ? [a, b, c] : [a, c, b]) {
          position.push(corner.x, corner.y, corner.z)
          color.push(rgb[0], rgb[1], rgb[2])
        }
      }
    },
    disc(u: number, v: number, r: number, hex: string, lift: number, segments = 20) {
      art.poly(Array.from({ length: segments }, (_, i): Point => [u + Math.cos((i / segments) * TAU) * r, v + Math.sin((i / segments) * TAU) * r]), hex, lift)
    },
    ring(u: number, v: number, r0: number, r1: number, hex: string, lift: number, segments = 64) {
      for (let i = 0; i < segments; i++) {
        const p = (i / segments) * TAU
        const q = ((i + 1) / segments) * TAU
        art.poly([[u + Math.cos(p) * r0, v + Math.sin(p) * r0], [u + Math.cos(p) * r1, v + Math.sin(p) * r1], [u + Math.cos(q) * r1, v + Math.sin(q) * r1], [u + Math.cos(q) * r0, v + Math.sin(q) * r0]], hex, lift)
      }
    },
    build() {
      const count = position.length / 3
      const geometry = new THREE.BufferGeometry()
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
      geometry.setAttribute('normal', new THREE.Float32BufferAttribute(Array.from({ length: count }, () => [n.x, n.y, n.z]).flat(), 3))
      geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(count * 2), 2))
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 3))
      return geometry
    },
  }
  return art
}

/** A path as points a fixed STEP apart, so a distance along it is an index. */
interface Path {
  points: Float32Array
  segments: number
}

/**
 * Joins polylines end to end, rounds the corners where they meet, and resamples the result at a fixed spacing.
 * `marks` are the distances along the path at which each polyline ends.
 */
function createPath(pieces: THREE.Vector3[][]): { path: Path; marks: number[] } {
  const dense: THREE.Vector3[] = []
  const ends: number[] = []
  for (const piece of pieces) {
    piece.forEach((point, i) => { if (i > 0 || dense.length === 0) dense.push(point.clone()) })
    ends.push(dense.length - 1)
  }
  const before = new THREE.Vector3()
  const current = new THREE.Vector3()
  for (let pass = 0; pass < 4; pass++) {
    before.copy(dense[0])
    for (let i = 1; i < dense.length - 1; i++) {
      current.copy(dense[i])
      dense[i].multiplyScalar(2).add(before).add(dense[i + 1]).multiplyScalar(0.25)
      before.copy(current)
    }
  }
  const walked = [0]
  for (let i = 1; i < dense.length; i++) walked.push(walked[i - 1] + dense[i].distanceTo(dense[i - 1]))
  const segments = Math.floor(walked[walked.length - 1] / STEP)
  const points = new Float32Array((segments + 1) * 3)
  let k = 0
  for (let i = 0; i <= segments; i++) {
    const d = i * STEP
    while (k < walked.length - 2 && walked[k + 1] < d) k++
    current.lerpVectors(dense[k], dense[k + 1], (d - walked[k]) / Math.max(1e-6, walked[k + 1] - walked[k]))
    points.set([current.x, current.y, current.z], i * 3)
  }
  return { path: { points, segments }, marks: ends.map((i) => Math.min(walked[i], segments * STEP)) }
}

/** Writes the point `d` world units along `path` to `out`. */
function at(path: Path, d: number, out: THREE.Vector3) {
  const f = Math.min(Math.max(d / STEP, 0), path.segments - 1e-3)
  const i = Math.floor(f)
  const t = f - i
  const p = path.points
  return out.set(lerp(p[i * 3], p[i * 3 + 3], t), lerp(p[i * 3 + 1], p[i * 3 + 4], t), lerp(p[i * 3 + 2], p[i * 3 + 5], t))
}

/** A copy of `path` with every point lowered by `drop` of its distance along the path. */
function lowered(path: Path, drop: (d: number) => number): Path {
  const points = path.points.slice()
  for (let i = 0; i <= path.segments; i++) points[i * 3 + 1] -= drop(i * STEP)
  return { points, segments: path.segments }
}

/** A trail's radius `d` world units from its tail, which tapers to a point. */
const girth = (d: number) => TRAIL * Math.max(0.03, smooth(ramp(d, 0, 0.5)))

/**
 * A tube along `path` with one ring per path point, so its draw range shows the trail up to any distance. Each
 * ring's frame is carried along the path from the ring before it, which keeps the tube from twisting.
 */
function createTube(path: Path) {
  const rings = path.segments + 1
  const position = new Float32Array(rings * (SIDES + 1) * 3)
  const normal = new Float32Array(rings * (SIDES + 1) * 3)
  const point = new THREE.Vector3()
  const ahead = new THREE.Vector3()
  const behind = new THREE.Vector3()
  const tangent = new THREE.Vector3()
  const previous = new THREE.Vector3()
  const side = new THREE.Vector3()
  const across = new THREE.Vector3()
  const turn = new THREE.Quaternion()
  for (let i = 0; i < rings; i++) {
    at(path, i * STEP, point)
    at(path, Math.min(i + 1, path.segments) * STEP, ahead)
    at(path, Math.max(i - 1, 0) * STEP, behind)
    tangent.subVectors(ahead, behind).normalize()
    if (i === 0) side.set(0, 1, 0).cross(tangent).normalize()
    else side.applyQuaternion(turn.setFromUnitVectors(previous, tangent)).normalize()
    across.crossVectors(tangent, side)
    previous.copy(tangent)
    const r = girth(i * STEP)
    for (let j = 0; j <= SIDES; j++) {
      const angle = (j / SIDES) * TAU
      const nx = Math.cos(angle) * side.x + Math.sin(angle) * across.x
      const ny = Math.cos(angle) * side.y + Math.sin(angle) * across.y
      const nz = Math.cos(angle) * side.z + Math.sin(angle) * across.z
      const o = (i * (SIDES + 1) + j) * 3
      position.set([point.x + nx * r, point.y + ny * r, point.z + nz * r], o)
      normal.set([nx, ny, nz], o)
    }
  }
  const index: number[] = []
  for (let i = 0; i < path.segments; i++) {
    for (let j = 0; j < SIDES; j++) {
      const p = i * (SIDES + 1) + j
      const q = p + SIDES + 1
      // With across = tangent x side, the ring runs counter-clockwise seen from ahead, so this order faces out.
      index.push(p, p + 1, q, q, p + 1, q + 1)
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3))
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3))
  geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(rings * (SIDES + 1) * 2), 2))
  geometry.setIndex(index)
  return geometry
}

/** A rounded rectangle path on a 2D canvas. */
function rounded(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath()
  g.moveTo(x + r, y)
  g.arcTo(x + w, y, x + w, y + h, r)
  g.arcTo(x + w, y + h, x, y + h, r)
  g.arcTo(x, y + h, x, y, r)
  g.arcTo(x, y, x + w, y, r)
  g.closePath()
}

/**
 * One player's pose for a frame: the body's centre, its lean and facing in radians, its squash, and its size.
 * `aside` moves the tag off the rope, and `tag` is the tag's own size.
 */
interface Pose {
  p: THREE.Vector3
  lean: number
  face: number
  sy: number
  show: number
  aside: number
  tag: number
}

const scene: IslandFactory = (ctx) => {
  const world = createWorld(ctx, {
    // Only the key lamp's direction matters to the toon surfaces. It lights the wall, the floor, and every face
    // that looks toward the front left, and leaves the faces that look right in the shadow tone.
    look: {
      keyFrom: [-0.67, 0.74, 0.85], key: '#ffffff', keyPower: 1,
      sky: '#ffffff', ground: '#ffffff', fillPower: 0.2,
      boxFrom: [0.8, 0.4, 0.5], box: '#ffffff', boxPower: 0.4,
      backdrop: '#000000', fog: [60, 120], poolDim: 1, dot: 4.5,
    },
    home: HOME,
    knots: KNOTS,
  })
  const { atlas, camera } = world

  // The outline's width is set in device pixels, so it is scaled to stay three CSS pixels on a dense screen.
  const contour = world.surface({ color: INK, outline: Math.round(3 * Math.min(2, typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1)) })
  const toon = (tones: readonly [string, string], coat = 0) => world.surface({ style: 'toon', color: tones[0], tone: tones[1], third: '#ffffff', coat })
  const paper = toon(PAPER)
  const mass = toon(VIOLET)
  const gold = toon(YELLOW, 1)
  const skins = [toon(CYAN, 1), toon(MAGENTA, 1)]
  // Flat art is white under its vertex colours, and its shadow tone multiplies them.
  const printed = world.surface({ style: 'toon', color: '#ffffff', tone: '#6f5cc4' })
  const flat = world.surface({ style: 'flat', color: '#ffffff' })
  const black = world.surface({ style: 'flat', color: INK })
  const sticker = world.surface({ style: 'flat', color: '#ffffff', map: atlas.texture, mapMode: 'print' })
  const lettering = world.surface({ style: 'flat', color: '#000000', map: atlas.texture, mapMode: 'decal', ink: '#ffffff' })

  const block = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, radius: number) => new RoundedBoxGeometry(x1 - x0, y1 - y0, z1 - z0, 4, radius).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)
  const pole = (x: number, z: number, y0: number, y1: number, r: number) => new THREE.CylinderGeometry(r, r, y1 - y0, 20).translate(x, (y0 + y1) / 2, z)
  const ball = (x: number, y: number, z: number, r: number) => new THREE.SphereGeometry(r, 20, 14).translate(x, y, z)
  const hoop = (x: number, y: number, z: number, major: number, minor: number) => new THREE.TorusGeometry(major, minor, 14, 44).translate(x, y, z)
  const merged = (parts: THREE.BufferGeometry[]) => mergeGeometries(parts.map(loose)) as THREE.BufferGeometry

  // Static parts in one material are one mesh. Their outlines are one more mesh for the whole arena.
  const hulls: THREE.BufferGeometry[] = []
  const solid = (parts: THREE.BufferGeometry[], material: THREE.Material) => {
    const mesh = world.mesh(merged(parts), material)
    world.scene.add(mesh)
    hulls.push(mesh.geometry)
    return mesh
  }

  // The cards, the platform caps, and the posts are paper white. The high ring's post stands in the gap between
  // the left and centre platforms and bends over the arena, so it is never behind the rope.
  const slabs = [LEFT, CENTRE, RIGHT]
  const neck = new THREE.CatmullRomCurve3([[POST_X, -0.05, -0.78], [POST_X, 1.5, -0.78], [POST_X, 2.75, -0.78], [POST_X + 0.14, 3.24, -0.62], [POST_X + 0.5, 3.52, -0.24], [PIVOT.x, 3.57, PLAY_Z]].map(([x, y, z]) => new THREE.Vector3(x, y, z)))
  const posts: [number, number, number][] = [[POST_X, -0.78, 2.7], [-2.1, -0.82, 2.5], [1.2, -0.82, 2.05], [2.28, -0.82, 2.27]]
  solid([
    block(-HALF, HALF, -0.22, 0, WALL_Z - 0.2, FRONT, 0.07),
    block(-HALF, HALF, -0.1, WALL_TOP, WALL_Z - 0.2, WALL_Z, 0.07),
    ...slabs.map((s) => block(s.x0 - 0.05, s.x1 + 0.05, s.top - 0.13, s.top, s.z0 - 0.05, s.z1 + 0.05, 0.05)),
    new THREE.TubeGeometry(neck, 64, 0.065, 14),
    ball(PIVOT.x, 3.57, PLAY_Z, 0.1),
    pole(PIVOT.x, PLAY_Z, RING_TOP.y + 0.04, 3.52, 0.03),
    ...posts.slice(1).map(([x, z, top]) => pole(x, z, -0.05, top, 0.065)),
    ...posts.map(([x, z]) => new THREE.CylinderGeometry(0.11, 0.14, 0.1, 24).translate(x, 0.04, z)),
  ], paper)

  // The platform bodies, the scoreboard, and the bands around the posts are deep violet.
  const bands = posts.flatMap(([x, z, top]) => [0.3, 0.62].map((share) => new THREE.TorusGeometry(0.072, 0.024, 10, 24).rotateX(Math.PI / 2).translate(x, top * share, z)))
  solid([
    block(LEFT.x0, LEFT.x1, LEFT.top - 0.5, LEFT.top - 0.1, LEFT.z0, LEFT.z1, 0.11),
    block(LEFT.x0 + 0.22, LEFT.x1 - 0.22, LEFT.top - 0.74, LEFT.top - 0.42, LEFT.z0 + 0.18, LEFT.z1 - 0.18, 0.1),
    block(CENTRE.x0, CENTRE.x1, -0.1, CENTRE.top - 0.1, CENTRE.z0, CENTRE.z1, 0.09),
    block(RIGHT.x0, RIGHT.x1, RIGHT.top - 0.48, RIGHT.top - 0.1, RIGHT.z0, RIGHT.z1, 0.11),
    block(RIGHT.x0 + 0.35, RIGHT.x1 - 0.35, -0.1, RIGHT.top - 0.4, RIGHT.z0 + 0.22, RIGHT.z1 - 0.22, 0.1),
    block(1.78, 2.78, BOARD_Y - 0.31, BOARD_Y + 0.31, -0.86, -0.7, 0.08),
    ...bands,
  ], mass)

  // The two lower rings, the collars under them, and the scoreboard's knob are yellow.
  solid([
    hoop(-2.1, 2.78, -0.82, 0.24, 0.06),
    ball(-2.1, 2.5, -0.82, 0.09),
    hoop(1.2, 2.33, -0.82, 0.24, 0.06),
    ball(1.2, 2.05, -0.82, 0.09),
    ball(2.28, BOARD_Y + 0.38, -0.78, 0.08),
  ], gold)

  // The platform fronts carry a printed stripe between two bolts, and two strokes of shine.
  const fronts = createArt((u, v, lift) => [u, v, lift], [0, 0, 1])
  for (const s of slabs) {
    const y = s === CENTRE ? 0.15 : s.top - 0.3
    const z = s.z1 + 0.003
    fronts.poly([[s.x0 + 0.3, y - 0.03], [s.x1 - 0.3, y - 0.03], [s.x1 - 0.3, y + 0.03], [s.x0 + 0.3, y + 0.03]], RAYS[0], z)
    for (const x of [s.x0 + 0.19, s.x1 - 0.19]) {
      fronts.disc(x, y, 0.062, INK, z, 18)
      fronts.disc(x, y, 0.04, YELLOW[0], z + 0.002, 18)
    }
    for (const [x, w] of [[s.x0 + 0.34, 0.05], [s.x0 + 0.45, 0.022]]) fronts.poly([[x, y + 0.06], [x + w, y + 0.06], [x + w + 0.05, y + 0.13], [x + 0.05, y + 0.13]], '#ffffff', z)
  }
  world.scene.add(world.bare(world.mesh(fronts.build(), printed)))

  // The high ring hangs from the post's arm and leans toward the player on the rope.
  const ring = new THREE.Group()
  ring.position.copy(RING_TOP)
  const ringMesh = world.mesh(new THREE.TorusGeometry(RING, 0.06, 14, 44).translate(0, -RING, 0), gold)
  ringMesh.add(world.bare(new THREE.Mesh(ringMesh.geometry, contour)))
  ring.add(ringMesh)
  world.scene.add(ring)

  // The wall's print: a keyline, a burst of rays from behind the high ring, and dots that grow toward the corners.
  const wall = createArt((u, v, lift) => [u, v, WALL_Z + lift], [0, 0, 1])
  const wx = HALF - GUTTER
  const wy = WALL_TOP - GUTTER
  wall.poly([[-wx - 0.035, 0], [wx + 0.035, 0], [wx + 0.035, wy + 0.035], [-wx - 0.035, wy + 0.035]], INK, 0.002)
  const sun: Point = [PIVOT.x, 2.3]
  const edge = (angle: number): Point => {
    const dx = Math.cos(angle)
    const dy = Math.sin(angle)
    const tx = dx > 0 ? (wx - sun[0]) / dx : dx < 0 ? (-wx - sun[0]) / dx : Infinity
    const ty = dy > 0 ? (wy - sun[1]) / dy : dy < 0 ? -sun[1] / dy : Infinity
    const t = Math.min(tx, ty)
    return [sun[0] + dx * t, sun[1] + dy * t]
  }
  const corners: Point[] = [[wx, wy], [-wx, wy], [-wx, 0], [wx, 0]]
  const RAY_COUNT = 28
  for (let k = 0; k < RAY_COUNT; k++) {
    const a0 = (k / RAY_COUNT) * TAU + 0.11
    const a1 = ((k + 1) / RAY_COUNT) * TAU + 0.11
    // A wedge that spans a corner of the wall takes the corner as one more point of its outline.
    const within = corners
      .map((corner) => ({ corner, angle: a0 + ((((Math.atan2(corner[1] - sun[1], corner[0] - sun[0]) - a0) % TAU) + TAU) % TAU) }))
      .filter((entry) => entry.angle < a1)
      .sort((p, q) => p.angle - q.angle)
    wall.poly([sun, edge(a0), ...within.map((entry) => entry.corner), edge(a1)], RAYS[k % 2], 0.004)
  }
  for (let row = 0; row * 0.13 < wy; row++) {
    for (let col = 0; col * 0.15 < wx * 2; col++) {
      const x = -wx + 0.08 + col * 0.15 + (row % 2) * 0.075
      const y = 0.07 + row * 0.13
      const r = 0.06 * smooth(ramp(Math.hypot((x - sun[0]) / 2.9, (y - sun[1]) / 1.9), 0.72, 1.3))
      if (r > 0.008 && x - r > -wx && x + r < wx && y + r < wy) wall.disc(x, y, r, '#4322b8', 0.006, 16)
    }
  }
  world.scene.add(world.bare(world.mesh(wall.build(), printed)))

  // The floor's print: a keyline, a lilac field with dots that grow toward the wall, a court ring, a warning band
  // along the front edge, and the two marks the players stand ready on.
  const floor = createArt((u, v, lift) => [u, lift, v], [0, 1, 0])
  const fz = FRONT - GUTTER
  floor.poly([[-wx - 0.035, WALL_Z], [wx + 0.035, WALL_Z], [wx + 0.035, fz + 0.035], [-wx - 0.035, fz + 0.035]], INK, 0.002)
  floor.poly([[-wx, WALL_Z], [wx, WALL_Z], [wx, fz], [-wx, fz]], FLOOR, 0.004)
  for (let row = 0; WALL_Z + 0.07 + row * 0.13 < 0.5; row++) {
    for (let col = 0; col * 0.15 < wx * 2; col++) {
      const x = -wx + 0.08 + col * 0.15 + (row % 2) * 0.075
      const z = WALL_Z + 0.07 + row * 0.13
      const r = 0.058 * smooth(ramp(z, 0.45, WALL_Z))
      if (r > 0.008 && x - r > -wx && x + r < wx) floor.disc(x, z, r, '#6540f0', 0.006, 16)
    }
  }
  floor.ring(PIVOT.x, 0.2, 1.02, 1.1, '#ffffff', 0.007)
  const band: Point = [fz - 0.2, fz - 0.05]
  floor.poly([[-wx, band[0] - 0.03], [wx, band[0] - 0.03], [wx, band[1] + 0.03], [-wx, band[1] + 0.03]], INK, 0.007)
  for (let k = 0; -wx + k * 0.22 - 0.15 < wx; k++) {
    const u = -wx + k * 0.22 - 0.15
    const within = (x: number) => Math.min(wx, Math.max(-wx, x))
    floor.poly([[within(u), band[1]], [within(u + 0.22), band[1]], [within(u + 0.37), band[0]], [within(u + 0.15), band[0]]], k % 2 ? INK : YELLOW[0], 0.009)
  }
  floor.ring(-1.72, PLAY_Z, 0.2, 0.26, INK, LEFT.top + 0.004, 40)
  floor.ring(PIVOT.x, PLAY_Z, 0.2, 0.26, INK, CENTRE.top + 0.004, 40)
  world.scene.add(world.bare(world.mesh(floor.build(), printed)))

  // The scoreboard: a rim in each player's colour around a dark socket, a lamp that fills it, and a label below.
  const sockets = world.bare(world.mesh(merged(LAMPS.map((lamp) => new THREE.CircleGeometry(0.15, 32).translate(lamp.x, lamp.y, -0.697))), black))
  world.scene.add(sockets)
  const lamps = LAMPS.map((at, k) => {
    solid([hoop(at.x, at.y, at.z, 0.15, 0.035)], skins[k])
    const lamp = world.mesh(new THREE.SphereGeometry(0.118, 24, 16).scale(1, 1, 0.42), skins[k])
    lamp.add(world.bare(new THREE.Mesh(lamp.geometry, contour)))
    lamp.position.copy(at)
    world.scene.add(lamp)
    const label = atlas.draw(96, 56, (g, w, h) => {
      g.fillStyle = '#fff'
      g.font = `700 44px ${FONT.display}`
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      g.fillText(`P${k + 1}`, w / 2, h / 2 + 3)
    })
    const plate = world.bare(world.mesh(atlas.plane(label, 0.2), lettering))
    plate.position.set(at.x, BOARD_Y - 0.2, -0.696)
    world.scene.add(plate)
    return lamp
  })

  world.scene.add(world.bare(world.mesh(merged(hulls), contour)))

  // The two paths. The active player comes round the left platform's corner to its mark, hops off the edge,
  // swings under the high ring, lets go, and lands on the right platform. The other player comes round the centre
  // platform's right end to its mark. In the last act it turns back, hops up to the right platform, and meets the
  // first trail there.
  const ground = (points: Point[], y: number) => new THREE.CatmullRomCurve3(points.map(([x, z]) => new THREE.Vector3(x, y, z))).getPoints((points.length - 1) * 12)
  const onRope = (angle: number) => new THREE.Vector3(PIVOT.x + Math.sin(angle) * ROPE, PIVOT.y - Math.cos(angle) * ROPE, PLAY_Z)
  const arc = (from: number, to: number, count: number) => Array.from({ length: count + 1 }, (_, i) => onRope(lerp(from, to, i / count)))
  const yLeft = LEFT.top + HC
  const yCentre = CENTRE.top + HC
  const yRight = RIGHT.top + HC
  const hookA = ground([[-2.38, -0.3], [-2.47, 0.05], [-2.33, 0.36], [-2.08, 0.42], [-1.72, PLAY_Z], [-1.44, PLAY_Z]], yLeft)
  const launch = onRope(SWING_FROM)
  const leap = new THREE.QuadraticBezierCurve3(hookA[hookA.length - 1], new THREE.Vector3(launch.x - Math.cos(SWING_FROM) * 0.2, launch.y - Math.sin(SWING_FROM) * 0.2, PLAY_Z), launch).getPoints(12)
  const release = onRope(SWING_TO)
  const LAND_X = 1.8
  const span = LAND_X - release.x
  const drop = (release.y + Math.tan(SWING_TO) * span - yRight) / (span * span)
  const flight = Array.from({ length: 37 }, (_, i) => {
    const dx = (i / 36) * span
    return new THREE.Vector3(release.x + dx, release.y + Math.tan(SWING_TO) * dx - drop * dx * dx, PLAY_Z)
  })
  const strideA = Array.from({ length: 17 }, (_, i) => new THREE.Vector3(lerp(LAND_X, 2.3, i / 16), yRight, PLAY_Z))
  const builtA = createPath([hookA.slice(0, 37), hookA.slice(36, 49), hookA.slice(48), leap, arc(SWING_FROM, 0, 44), arc(0, SWING_TO, 36), flight, strideA])
  const pathA = builtA.path
  const A = { home: builtA.marks[0], ready: builtA.marks[1], edge: builtA.marks[2], launch: builtA.marks[3], low: builtA.marks[4], release: builtA.marks[5], land: builtA.marks[6], end: builtA.marks[7] }

  const hookO = ground([[0.6, -0.1], [0.78, 0.25], [0.56, 0.6], [0.1, 0.5], [PIVOT.x, PLAY_Z]], yCentre)
  const dashO = Array.from({ length: 27 }, (_, i) => new THREE.Vector3(lerp(PIVOT.x, 0.55, i / 26), yCentre, PLAY_Z))
  const vault = new THREE.QuadraticBezierCurve3(dashO[dashO.length - 1], new THREE.Vector3(0.85, 1.6, PLAY_Z), new THREE.Vector3(1.22, yRight, PLAY_Z)).getPoints(24)
  const strideO = Array.from({ length: 21 }, (_, i) => new THREE.Vector3(lerp(1.22, 1.8, i / 20), yRight, PLAY_Z))
  const builtO = createPath([hookO.slice(0, 37), hookO.slice(36), dashO, vault, strideO])
  const pathO = builtO.path
  const O = { home: builtO.marks[0], ready: builtO.marks[1], vault: builtO.marks[2], land: builtO.marks[3], hit: builtO.marks[3] }

  // A trail lies on the ground behind a running player and rises to the player's middle in the air.
  const LIE = HC - TRAIL
  const trailPathA = lowered(pathA, (d) => LIE * (1 - smooth(ramp(d, A.edge - 0.05, A.launch + 0.1)) + smooth(ramp(d, A.land - 0.1, A.land + 0.16))))
  const trailPathO = lowered(pathO, (d) => LIE * (1 - smooth(ramp(d, O.vault - 0.05, O.vault + 0.3)) + smooth(ramp(d, O.land - 0.3, O.land + 0.05))))

  // The other player's run ends where its head first touches the active player's trail. The search walks the
  // run forward and stops at the first point within reach of the trail's last stretch. The starburst is centred
  // just above the head, clear of the active player.
  const contact = new THREE.Vector3(1.6, 1.3, PLAY_Z)
  const blast = new THREE.Vector3(1.45, 1.3, PLAY_Z)
  {
    const head = new THREE.Vector3()
    const near = new THREE.Vector3()
    search: for (let d = O.land; d < pathO.segments * STEP; d += 0.01) {
      at(pathO, d, head)
      head.y += 0.07
      for (let s = A.release; s < A.end; s += STEP) {
        if (at(trailPathA, s, near).distanceTo(head) > 0.2 + TRAIL) continue
        O.hit = d
        contact.lerpVectors(head, near, 0.75)
        blast.copy(head).setY(head.y + 0.12)
        break search
      }
    }
  }

  // A trail is a tube along its path, drawn up to the player, with a round cap on the open end.
  const tones = [CYAN, MAGENTA].map((pair) => pair.map((hex) => new THREE.Vector3(...linear(hex))))
  const trail = (path: Path) => {
    // Each trail has its own material, since the update recolours the two trails separately.
    const material = world.studio.surface({ style: 'toon', color: CYAN[0], tone: CYAN[1], third: '#ffffff', coat: 1 })
    const geometry = createTube(path)
    const tube = world.mesh(geometry, material)
    tube.frustumCulled = false
    const hull = world.bare(new THREE.Mesh(geometry, contour))
    hull.frustumCulled = false
    const cap = world.mesh(new THREE.SphereGeometry(TRAIL, 16, 10), material)
    cap.add(world.bare(new THREE.Mesh(cap.geometry, contour)))
    world.scene.add(tube, hull, cap)
    return { path, material, geometry, cap, shown: -1 }
  }
  const trailA = trail(trailPathA)
  const trailO = trail(trailPathO)
  const reveal = (t: ReturnType<typeof trail>, d: number) => {
    if (Math.abs(d - t.shown) < 1e-5) return
    t.shown = d
    t.geometry.setDrawRange(0, Math.floor(Math.max(d, 0) / STEP) * SIDES * 6)
    at(t.path, d, t.cap.position)
    t.cap.scale.setScalar(girth(d) / TRAIL)
    t.cap.visible = d > 0.02
  }

  // A player: a capsule body with feet and a topper in the player's colour, a white visor with two eyes, a hull
  // of the whole figure, and a tag above it that always faces the camera.
  const figures = ([0, 1] as const).map((k) => {
    const root = new THREE.Group()
    const turn = new THREE.Group()
    root.add(turn)
    const foot = (x: number) => new THREE.SphereGeometry(0.075, 16, 12).scale(1, 0.75, 1.35).translate(x, -0.27, 0.03)
    const topper = k === 0
      ? [new THREE.CylinderGeometry(0.022, 0.022, 0.16, 12).translate(0, 0.33, 0), new THREE.SphereGeometry(0.058, 16, 12).translate(0, 0.42, 0)]
      : [new THREE.SphereGeometry(0.07, 16, 12).translate(-0.115, 0.255, 0), new THREE.SphereGeometry(0.07, 16, 12).translate(0.115, 0.255, 0)]
    const body = merged([new THREE.CapsuleGeometry(0.2, 0.14, 10, 24), foot(-0.095), foot(0.095), ...topper])
    const visor = loose(new THREE.SphereGeometry(0.13, 24, 16).scale(1.22, 0.74, 0.62).translate(0, 0.075, 0.135))
    const eye = (x: number) => new THREE.SphereGeometry(0.03, 12, 10).scale(0.7, 1.25, 0.4).translate(x, 0.08, 0.207)
    turn.add(
      world.mesh(body, skins[k]),
      world.mesh(visor, paper),
      world.bare(world.mesh(merged([eye(-0.055), eye(0.055)]), black)),
      world.bare(world.mesh(merged([body, visor]), contour)),
    )
    const print = atlas.draw(220, 170, (g, w, h) => {
      const pointer = () => {
        g.beginPath()
        g.moveTo(w / 2 - 26, h - 64)
        g.lineTo(w / 2, h - 14)
        g.lineTo(w / 2 + 26, h - 64)
        g.closePath()
      }
      g.lineJoin = 'round'
      g.lineWidth = 20
      g.strokeStyle = INK
      g.fillStyle = k === 0 ? CYAN[0] : MAGENTA[0]
      pointer()
      g.stroke()
      rounded(g, 12, 12, w - 24, h - 84, 28)
      g.stroke()
      g.fill()
      pointer()
      g.fill()
      g.fillStyle = INK
      g.font = `700 74px ${FONT.display}`
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      g.fillText(`P${k + 1}`, w / 2, 12 + (h - 84) / 2 + 5)
    })
    const tag = world.bare(world.mesh(atlas.plane(print, 0.3), sticker))
    tag.renderOrder = 6
    world.scene.add(root, tag)
    return { root, turn, tag }
  })

  // Line work: the grapple line and its hook, the speed lines, and the small marks around a catch or a taut line
  // are one ink. The tether is a second ink, so it can take the colour of whoever throws it.
  const origin = new THREE.Vector3()
  const lines = world.ink({ capacity: 64, color: '#ffffff', width: 0.04, minPx: 1.4 })
  lines.mesh.renderOrder = 4
  const stroke = (color: string, width: number) => lines.line([origin, origin], { color, width, alpha: 0 })
  const rope = [stroke(INK, 2.1), lines.dot(origin, { color: INK, width: 4.4, alpha: 0 }), stroke('#ffffff', 1), lines.dot(origin, { color: YELLOW[0], width: 2.8, alpha: 0 })]
  const streaks = Array.from({ length: STREAKS * STREAK_PARTS }, () => stroke('#ffffff', 0.8))
  const sparks = Array.from({ length: 6 }, () => stroke('#ffffff', 0.9))
  const twang = Array.from({ length: 4 }, () => stroke('#ffffff', 0.8))
  const alarm = Array.from({ length: 3 }, () => stroke('#ffffff', 0.9))
  const dust = Array.from({ length: 4 }, () => stroke('#ffffff', 0.9))
  const clip = [lines.dot(origin, { color: INK, width: 3.8, alpha: 0 }), lines.dot(origin, { color: YELLOW[0], width: 2.3, alpha: 0 })]
  const tether = world.ink({ capacity: TETHER * 2 + 2, color: '#ffffff', width: 0.034, minPx: 1.4 })
  tether.mesh.renderOrder = 3
  const span0 = Array.from({ length: TETHER + 1 }, () => origin)
  const tetherUnder = tether.line(span0, { color: INK, width: 2.2 })
  const tetherOver = tether.line(span0)
  const tetherColor = (tether.mesh.material as THREE.ShaderMaterial).uniforms.uColor.value as THREE.Vector3

  // The knockout's starburst: an ink star, a yellow star, and a white one, with ticks between the points and the
  // two letters on top. It always faces the camera.
  const star = createArt((u, v, lift) => [u, v, lift], [0, 0, 1])
  const POINTS = 13
  const spikes = (outer: number, inner: number, twist: number, hex: string, lift: number) => {
    for (let k = 0; k < POINTS; k++) {
      const a = (k / POINTS) * TAU + twist
      const reach = outer * (0.86 + 0.28 * ((k * 7) % 5) / 4)
      const half = (0.5 / POINTS) * TAU
      star.poly([[0, 0], [Math.cos(a - half) * inner, Math.sin(a - half) * inner], [Math.cos(a) * reach, Math.sin(a) * reach], [Math.cos(a + half) * inner, Math.sin(a + half) * inner]], hex, lift)
    }
  }
  spikes(0.52, 0.32, 0, INK, 0)
  spikes(0.45, 0.26, 0, YELLOW[0], 0.004)
  spikes(0.29, 0.17, 0.24, '#ffffff', 0.008)
  for (let k = 0; k < POINTS; k++) {
    const a = ((k + 0.5) / POINTS) * TAU
    const p: Point = [Math.cos(a), Math.sin(a)]
    const q: Point = [-Math.sin(a) * 0.018, Math.cos(a) * 0.018]
    star.poly([[p[0] * 0.5 + q[0], p[1] * 0.5 + q[1]], [p[0] * 0.5 - q[0], p[1] * 0.5 - q[1]], [p[0] * (0.62 + 0.07 * (k % 3)), p[1] * (0.62 + 0.07 * (k % 3))]], '#ffffff', 0.002)
  }
  const burst = new THREE.Group()
  const starMesh = world.bare(world.mesh(star.build(), flat))
  const letters = atlas.draw(440, 250, (g, w, h) => {
    g.translate(w / 2, h / 2)
    g.transform(1, 0, -0.2, 1, 0, 0)
    g.rotate(-0.06)
    g.font = `700 196px ${FONT.display}`
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.lineJoin = 'round'
    g.lineWidth = 30
    g.strokeStyle = '#ffffff'
    g.strokeText('KO', 0, 10)
    g.fillStyle = YELLOW[1]
    g.fillText('KO', 9, 19)
    g.fillStyle = INK
    g.fillText('KO', 0, 10)
  })
  const ko = world.bare(world.mesh(atlas.plane(letters, 0.44), sticker))
  ko.position.z = 0.02
  ko.renderOrder = 7
  burst.add(starMesh, ko)
  world.scene.add(burst)

  // The visitor's choice of active player, and `swap`, which eases toward it. The rest is scratch for each frame.
  let chosen = 0
  let swap = 0
  const poseA: Pose = { p: new THREE.Vector3(), lean: 0, face: 0, sy: 1, show: 1, aside: 0, tag: 1 }
  const poseO: Pose = { p: new THREE.Vector3(), lean: 0, face: 0, sy: 1, show: 1, aside: 0, tag: 1 }
  const ringEnd = new THREE.Vector3()
  const tip = new THREE.Vector3()
  const from = new THREE.Vector3()
  const to = new THREE.Vector3()
  const p0 = new THREE.Vector3()
  const p1 = new THREE.Vector3()
  const along = new THREE.Vector3()
  const normal = new THREE.Vector3()
  const anchorRing = new THREE.Vector3()
  const anchorTrail = new THREE.Vector3()
  const anchorMarker = new THREE.Vector3()

  /** Poses a figure between the pose of the role it holds and the pose of the role it is taking. */
  const place = (figure: (typeof figures)[number], held: Pose, taking: Pose, t: number, look: number) => {
    const hop = Math.sin(Math.PI * t)
    const sy = lerp(held.sy, taking.sy, t)
    const show = lerp(held.show, taking.show, t)
    const wide = show / Math.sqrt(Math.max(sy, 0.2))
    figure.root.position.lerpVectors(held.p, taking.p, t)
    figure.root.position.y += hop * 0.55
    figure.root.rotation.z = lerp(held.lean, taking.lean, t) - TAU * smooth(t)
    figure.root.scale.set(wide, sy * show, wide)
    figure.root.visible = show > 0.004
    figure.turn.rotation.y = lerp(held.face, taking.face, t) + look
    const aside = lerp(held.aside, taking.aside, t)
    figure.tag.position.copy(figure.root.position)
    figure.tag.position.x -= 0.36 * aside
    figure.tag.position.y += 0.78 - 0.2 * aside
    figure.tag.quaternion.copy(camera.quaternion)
    const size = show * lerp(held.tag, taking.tag, t)
    figure.tag.scale.setScalar(Math.max(size, 1e-3))
    figure.tag.visible = size > 0.004
  }

  /** Lays the speed lines behind the point `d` along `path`, at a strength of 0 to 1 and a scale of their length. */
  const streak = (path: Path, d: number, strength: number, scale: number) => {
    for (let n = 0; n < STREAKS; n++) {
      const offset = (n < STREAKS / 2 ? -1 : 1) * (0.17 + 0.14 * (n % 2))
      const length = (0.5 + 0.22 * ((n * 3) % 4)) * scale
      const lag = 0.3 + 0.06 * ((n * 2) % 3)
      for (let j = 0; j < STREAK_PARTS; j++) {
        const index = streaks[n * STREAK_PARTS + j]
        const d0 = d - lag - (length * j) / STREAK_PARTS
        const d1 = d - lag - (length * (j + 1)) / STREAK_PARTS
        if (strength < 0.01 || d1 < 0.05) {
          lines.fade(index, 0)
          continue
        }
        at(path, d0, p0)
        at(path, d1, p1)
        along.subVectors(p0, p1).normalize()
        normal.set(-along.y, along.x, 0)
        lines.move(index, p0.addScaledVector(normal, offset), p1.addScaledVector(normal, offset))
        lines.fade(index, strength * (1 - j / STREAK_PARTS))
      }
    }
  }

  return world.finish((state) => {
    const { frame } = state
    const arrival = state.rewind('arrival')
    const work = state.rewind('work')
    const impact = state.rewind('impact')
    swap = approach(swap, chosen, frame.dt, 0.13)
    if (swap !== chosen) state.busy = true
    const hit = ramp(impact, HIT, HIT + 0.08)
    const taut = glide(work, 0.79, 0.86)

    // The active player: to the mark, to the platform's edge, along the rope, through the air, and to a stop.
    const swing = ramp(work, 0.16, 0.5)
    const fall = ramp(work, 0.5, 0.585)
    const dA = lerp(A.home, A.ready, glide(arrival, 0.1, 0.52))
      + (A.edge - A.ready) * glide(work, 0, 0.1)
      + (A.release - A.edge) * smooth(swing)
      + (A.land - A.release) * fall * fall
      + (A.end - A.land) * easeOut(ramp(work, 0.585, 0.67))
    at(pathA, dA, poseA.p)
    const theta = Math.atan2(poseA.p.x - PIVOT.x, PIVOT.y - poseA.p.y)
    const hung = smooth(ramp(dA, A.edge, A.launch)) * (1 - smooth(ramp(dA, A.release, A.land)))
    const crouch = bump(work, 0.07, 0.13, 0.19)
    const landed = bump(work, 0.575, 0.6, 0.69)
    const cheer = bump(impact, HIT + 0.08, HIT + 0.16, HIT + 0.28)
    poseA.lean = theta * hung - 0.07 * taut * (1 - hit)
    poseA.aside = hung
    poseA.face = lerp(lerp(0.8, -0.8, glide(work, 0.62, 0.72)), -0.2, glide(impact, HIT + 0.06, HIT + 0.2))
    poseA.sy = 1 - 0.2 * crouch + 0.1 * Math.sin(Math.PI * swing) - 0.26 * landed + 0.1 * cheer
    poseA.p.y += 0.2 * cheer - HC * (0.2 * crouch + 0.26 * landed)

    // The other player: to the mark, a duck as the swing passes overhead, and the run that ends at the trail.
    const run = ramp(impact, 0.04, HIT)
    const dO = lerp(O.home, O.ready, glide(arrival, 0.16, 0.56)) + (O.hit - O.ready) * run * run * (2 - run)
    at(pathO, dO, poseO.p)
    const duck = bump(work, 0.25, 0.33, 0.42)
    const knock = easeOut(hit)
    poseO.lean = 0.1 * taut * (1 - ramp(impact, 0, 0.06)) - 0.22 * Math.sin(Math.PI * run) * (1 - hit) + 1.5 * knock
    poseO.face = lerp(-0.8, 0.8, glide(work, 0.6, 0.68))
    poseO.sy = 1 - 0.26 * duck
    poseO.tag = 1 - duck
    poseO.p.x -= 0.16 * knock
    poseO.p.y += 0.14 * knock - HC * 0.26 * duck
    poseO.show = 1 - smooth(ramp(impact, HIT + 0.01, HIT + 0.12))

    // The trails follow their players. The knocked-out player's trail winds back to nothing.
    reveal(trailA, dA)
    reveal(trailO, dO * (1 - glide(impact, HIT + 0.03, HIT + 0.22)))
    trailA.material.uniforms.uBase.value.lerpVectors(tones[0][0], tones[1][0], swap)
    trailA.material.uniforms.uTone.value.lerpVectors(tones[0][1], tones[1][1], swap)
    trailO.material.uniforms.uBase.value.lerpVectors(tones[1][0], tones[0][0], swap)
    trailO.material.uniforms.uTone.value.lerpVectors(tones[1][1], tones[0][1], swap)

    // The grapple line flies to the ring, holds through the swing, and reels back in. The ring leans with it.
    const shoot = easeOut(ramp(work, 0.05, 0.145))
    const reel = smooth(ramp(work, 0.5, 0.56))
    const tilt = theta * 0.5 * ramp(work, 0.14, 0.2) * (1 - reel)
    ring.rotation.z = tilt
    ringEnd.set(RING_TOP.x + Math.sin(tilt) * HANG, RING_TOP.y - Math.cos(tilt) * HANG, PLAY_Z)
    tip.lerpVectors(poseA.p, ringEnd, shoot * (1 - reel))
    const roped = shoot > 0 && reel < 1 ? 1 : 0
    for (let k = 0; k < rope.length; k++) {
      lines.move(rope[k], k % 2 ? tip : poseA.p, tip)
      lines.fade(rope[k], roped)
    }
    const caught = bump(work, 0.135, 0.17, 0.27)
    for (let k = 0; k < sparks.length; k++) {
      const angle = (k / sparks.length) * TAU + 0.5
      from.set(Math.cos(angle), Math.sin(angle), 0)
      lines.move(sparks[k], p0.copy(ringEnd).addScaledVector(from, 0.14 + 0.1 * caught), p1.copy(ringEnd).addScaledVector(from, 0.16 + 0.3 * caught))
      lines.fade(sparks[k], caught)
    }

    // Small marks: three ticks over the player who ducks, and dust kicked out where the swing lands.
    for (let k = 0; k < alarm.length; k++) {
      const angle = Math.PI * (0.3 + 0.2 * k)
      from.set(Math.cos(angle), Math.sin(angle), 0)
      lines.move(alarm[k], p0.copy(poseO.p).addScaledVector(from, 0.42), p1.copy(poseO.p).addScaledVector(from, 0.46 + 0.12 * duck))
      lines.fade(alarm[k], duck)
    }
    for (let k = 0; k < dust.length; k++) {
      const side = k % 2 ? 1 : -1
      const rise = k < 2 ? 0.02 : 0.12
      p0.set(poseA.p.x + side * (0.24 + 0.16 * landed), RIGHT.top + 0.04 + rise * landed, PLAY_Z + 0.1)
      p1.set(poseA.p.x + side * (0.3 + 0.36 * landed), RIGHT.top + 0.04 + rise * 2.2 * landed, PLAY_Z + 0.1)
      lines.move(dust[k], p0, p1)
      lines.fade(dust[k], landed)
    }

    // The tether is thrown slack from the other player, pulls taut, and whips back when its thrower is out.
    const thrown = easeOut(ramp(work, 0.67, 0.78))
    const slack = (1 - taut) * thrown
    const recoil = smooth(ramp(impact, HIT, HIT + 0.1))
    from.copy(poseO.p).lerp(poseA.p, recoil)
    to.lerpVectors(poseO.p, poseA.p, thrown)
    to.y += 0.4 * Math.sin(Math.PI * thrown)
    for (let j = 0; j < TETHER; j++) {
      const u0 = j / TETHER
      const u1 = (j + 1) / TETHER
      p0.lerpVectors(from, to, u0)
      p1.lerpVectors(from, to, u1)
      p0.y -= 0.34 * slack * 4 * u0 * (1 - u0)
      p1.y -= 0.34 * slack * 4 * u1 * (1 - u1)
      tether.move(tetherUnder + j, p0, p1)
      tether.move(tetherOver + j, p0, p1)
    }
    const linked = thrown > 0 ? 1 - recoil : 0
    tether.opacity(linked * (1 - Math.sin(Math.PI * swap)))
    for (let k = 0; k < clip.length; k++) {
      lines.move(clip[k], to, to)
      lines.fade(clip[k], linked)
    }
    tetherColor.lerpVectors(tones[1][0], tones[0][0], swap)
    const strain = taut * (1 - glide(impact, 0, 0.1))
    along.subVectors(to, from).normalize()
    normal.set(-along.y, along.x, 0)
    for (let k = 0; k < twang.length; k++) {
      const offset = (k < 2 ? 0.08 : 0.14) * (k % 2 ? -1 : 1)
      const half = k < 2 ? 0.14 : 0.08
      p0.lerpVectors(from, to, 0.5).addScaledVector(normal, offset).addScaledVector(along, -half)
      p1.lerpVectors(from, to, 0.5).addScaledVector(normal, offset).addScaledVector(along, half)
      lines.move(twang[k], p0, p1)
      lines.fade(twang[k], strain)
    }

    // Speed lines trail the swing, and then the run.
    if (impact > 0) streak(pathO, dO, bump(impact, 0.08, 0.2, HIT + 0.03), 0.5)
    else streak(pathA, dA, Math.sin(Math.PI * ramp(work, 0.22, 0.585)), 1)
    lines.opacity(1 - Math.sin(Math.PI * swap))

    // The figures take the two roles, and trade them with a hop when the visitor chooses the other player.
    const look = frame.tiltX * 0.3
    place(figures[0], poseA, poseO, swap, look)
    place(figures[1], poseO, poseA, swap, look)

    // The knockout: the starburst, the letters, and the winner's lamp all follow the hit.
    const pop = seat(hit)
    burst.visible = hit > 0
    burst.position.copy(camera.position).sub(blast).normalize().multiplyScalar(0.32).add(blast)
    burst.quaternion.copy(camera.quaternion)
    burst.scale.setScalar(Math.max(1e-3, pop * (1 - 0.08 * glide(impact, 0.78, 1))))
    starMesh.rotation.z = -0.5 * (1 - easeOut(hit))
    ko.scale.setScalar(Math.max(1e-3, seat(ramp(impact, HIT + 0.015, HIT + 0.1))))
    for (let k = 0; k < lamps.length; k++) {
      const fill = pop * (k === 0 ? 1 - swap : swap)
      lamps[k].scale.setScalar(Math.max(1e-3, fill))
      lamps[k].visible = fill > 0.004
    }

    anchorRing.set(RING_TOP.x + Math.sin(tilt) * RING, RING_TOP.y - Math.cos(tilt) * RING, PLAY_Z)
    at(trailPathA, Math.min(Math.max(dA - 0.45, A.home * 0.6), A.low + 0.55), anchorTrail)
    anchorMarker.lerpVectors(LAMPS[0], LAMPS[1], swap)
    world.anchors.set('ring', anchorRing)
    world.anchors.set('trail', anchorTrail)
    world.anchors.set('contact', contact)
    world.anchors.set('marker', anchorMarker)
  }, {
    command(name, value) {
      if (name === 'player') chosen = value === 'p2' ? 1 : 0
    },
  })
}

export default scene
