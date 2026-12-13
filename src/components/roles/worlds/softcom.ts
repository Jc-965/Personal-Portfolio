/**
 * The SoftCom Lab world: a chronophotograph drawn in light. A black glass photographic plate stands in two cast
 * iron feet and leans back a little. A figure of thirteen body keypoints is recorded on it as points and thin lines
 * of light over a faint measuring grid. The exercise is one repetition of a squat followed by a press overhead,
 * posed from a few key poses with fixed bone lengths and planted feet.
 *
 * In a row the plate rests finished, with every exposure of the repetition on it, and the bright figure follows the
 * pointer along the row of exposures. On the journey page the arrival shows one standing figure as points of light,
 * and a scan line joins them into a skeleton. The work act scrubs the repetition with the scroll: the figure moves
 * along the plate and leaves a dimmer exposure at every station, while arcs at the elbow and the knee show the angle
 * measured between the bones. Hovering a keypoint, or pressing one, names it. The last act holds the finished plate
 * and lights the caption along its lower edge.
 */
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { clamp01, glide, lerp, linear, ramp, smooth, smoother } from '../worldkit/math'
import { FONT, type Region } from '../worldkit/text'
import type { Shot } from '../worldkit/rig'
import { createWorld } from '../worldkit/world'
import type { IslandFactory } from '../types'

/** The plate leans back by this many radians. */
const TILT = 0.1
/** The glass in world units. A point on its face is u across, v up from the lower edge, and w out of the face. */
const PLATE_W = 3.6
const PLATE_H = 2.3
const FACE = new THREE.Matrix4().makeRotationX(-TILT).setPosition(0, 0.13, 0.06)
const face = (u: number, v: number, w = 0) => new THREE.Vector3(u, v, w).applyMatrix4(FACE)
const list = (p: THREE.Vector3): [number, number, number] => [p.x, p.y, p.z]

/** The slab's thickness, the width of its ground bevel, the corner it has clipped, and its notches along the top. */
const THICK = 0.08
const BEVEL = 0.022
const CLIP = 0.17
const NOTCH = 0.026
const NOTCHES = [1.42, 1.33, 1.24]
/** The picture's rectangle on the plate, the ground line the figure stands on, and how far print lies off the emulsion. */
const EDGE = 1.62
const TOP = 2.13
const BOTTOM = 0.44
const GROUND = 0.64
const LIFT = 0.003

/** The stations along the ground where an exposure is made, one every STEP, and the first one's u. */
const STATIONS = 11
const STEP = 0.25
const FIRST = -1.25
const TRAVEL = STEP * (STATIONS - 1)
/** The part of the work act over which the repetition runs. The camera's two tracking knots sit at its ends. */
const SCRUB: [number, number] = [0.1, 0.88]

/** The figure: its height in world units, and the radians it turns from a pure profile, away from the viewer. */
const STATURE = 1.15
const TURN = -0.5
const COS_TURN = Math.cos(TURN)
const SIN_TURN = Math.sin(TURN)
/** Body lengths as shares of the stature, and the radians the head is carried forward of the neck. */
const BODY = { leg: 0.245, torso: 0.29, upper: 0.165, fore: 0.15, head: 0.112, hip: 0.085, shoulder: 0.155, stance: 0.095, ankle: 0.04 }
const NOD = 0.4
/** How far the upper arm and the forearm point out from the body, as a share of their length along the body. */
const ARM_OUT = 0.1
const FORE_OUT = 0.03

const KEYPOINTS = 13
/** The point between the shoulders, which the neck is drawn to. It is recorded after the keypoints and is not one. */
const NECK = KEYPOINTS
/** Bones as pairs of points with their brightness. The far side of the body is drawn dimmer. */
const BONES: readonly (readonly [number, number, number])[] = [[0, NECK, 0.9], [1, 2, 0.7], [1, 3, 0.5], [3, 5, 0.5], [2, 4, 1], [4, 6, 1], [1, 7, 0.5], [2, 8, 1], [7, 8, 0.7], [7, 9, 0.5], [9, 11, 0.5], [8, 10, 1], [10, 12, 1]]
/** Each keypoint's brightness: the nose and the near (right) side are full, and the far (left) side is dimmer. */
const KEYPOINT_BRIGHT = Float32Array.from({ length: KEYPOINTS }, (_, i) => (i % 2 === 0 ? 1 : 0.6))
/** The keypoints whose angle is measured: the near elbow and the near knee, each with the two keypoints beside it. */
const MEASURES: readonly (readonly [number, number, number])[] = [[4, 2, 6], [10, 8, 12]]
/** How far each measure's numerals sit from the joint, outside the angle and opposite the arc. */
const NUMERALS_AT = [0.118, 0.128]

/**
 * The repetition's key poses: standing, a squat with the arms reaching forward, standing with the hands at the
 * shoulders, the press overhead, and standing again. Each row is the time on the repetition's clock, the hips'
 * height and setback, the trunk's lean, and the flexion of the shoulder and the elbow. Lengths are shares of the
 * stature and angles are radians.
 */
const POSES: readonly (readonly number[])[] = [
  [0, 0.528, 0, 0.03, 0.07, 0.24],
  [0.3, 0.34, -0.16, 0.6, 1.26, 0.42],
  [0.5, 0.528, 0, 0.02, 0.73, 2.23],
  [0.7, 0.5295, 0, -0.02, 3.0, 0.17],
  [1, 0.528, 0, 0.03, 0.07, 0.24],
]

/** Writes keypoint `i` at the body point (x to the figure's right, y up, z forward) as the plate records it. */
const record = (out: Float32Array, i: number, x: number, y: number, z: number) => {
  out[i * 2] = STATURE * (z * COS_TURN - x * SIN_TURN)
  out[i * 2 + 1] = STATURE * y
}

/**
 * Poses the figure at `t` on the repetition's clock, and writes each point's u from its station and v from the
 * ground. The pose eases between the key poses. The trunk and the arms are laid out from the hips, and each knee is
 * solved from its hip and its planted ankle, so every bone keeps its length.
 */
function pose(t: number, out: Float32Array) {
  let k = 0
  while (k < POSES.length - 2 && t > POSES[k + 1][0]) k++
  const a = POSES[k]
  const b = POSES[k + 1]
  const f = smooth((t - a[0]) / (b[0] - a[0]))
  const hipY = lerp(a[1], b[1], f)
  const hipZ = lerp(a[2], b[2], f)
  const lean = lerp(a[3], b[3], f)
  const raise = lerp(a[4], b[4], f)
  const bend = lerp(a[5], b[5], f)
  const shoulderY = hipY + BODY.torso * Math.cos(lean)
  const shoulderZ = hipZ + BODY.torso * Math.sin(lean)
  // The head stays more upright than the trunk.
  record(out, 0, 0, shoulderY + BODY.head * Math.cos(lean * 0.5 + NOD), shoulderZ + BODY.head * Math.sin(lean * 0.5 + NOD))
  record(out, NECK, 0, shoulderY, shoulderZ)
  const upper = BODY.upper / Math.hypot(1, ARM_OUT)
  const fore = BODY.fore / Math.hypot(1, FORE_OUT)
  for (let side = 0; side < 2; side++) {
    // The left side first, as the keypoints are ordered. x is positive on the figure's right.
    const sx = side === 0 ? -1 : 1
    const shoulderX = sx * BODY.shoulder
    const elbowX = shoulderX + sx * ARM_OUT * upper
    const elbowY = shoulderY - Math.cos(raise) * upper
    const elbowZ = shoulderZ + Math.sin(raise) * upper
    record(out, 1 + side, shoulderX, shoulderY, shoulderZ)
    record(out, 3 + side, elbowX, elbowY, elbowZ)
    record(out, 5 + side, elbowX + sx * FORE_OUT * fore, elbowY - Math.cos(raise + bend) * fore, elbowZ + Math.sin(raise + bend) * fore)
    // The leg: the knee lies on the circle both bones allow, on the side the pole points to, forward and a little out.
    const ankleX = sx * BODY.stance
    const hipX = sx * BODY.hip
    let dx = hipX - ankleX
    let dy = hipY - BODY.ankle
    let dz = hipZ
    const reach = Math.hypot(dx, dy, dz)
    dx /= reach
    dy /= reach
    dz /= reach
    const along = Math.min(reach, BODY.leg * 2 - 1e-4) / 2
    const out2 = Math.sqrt(BODY.leg * BODY.leg - along * along)
    let px = sx * 0.28
    let py = 0
    let pz = 1
    const shared = px * dx + py * dy + pz * dz
    px -= shared * dx
    py -= shared * dy
    pz -= shared * dz
    const pole = out2 / Math.hypot(px, py, pz)
    record(out, 7 + side, hipX, hipY, hipZ)
    record(out, 9 + side, ankleX + dx * along + px * pole, BODY.ankle + dy * along + py * pole, dz * along + pz * pole)
    record(out, 11 + side, ankleX, BODY.ankle, 0)
  }
}

const HOME: Shot = { at: list(face(0, 1.09)), span: [4.0, 2.85], yaw: 0.3, pitch: 0.1 }
const KNOTS = [
  { t: 0, shot: HOME },
  { t: 0.62, shot: { at: list(face(0, 1.12)), span: [3.95, 2.75], yaw: 0.17, pitch: 0.06 } },
  { t: 1 + SCRUB[0], shot: { at: list(face(FIRST + 0.38, 1.3)), span: [1.7, 1.74], yaw: 0.14, pitch: 0.03, pool: 1.6 } },
  { t: 1 + SCRUB[1], shot: { at: list(face(FIRST + TRAVEL - 0.42, 1.3)), span: [1.7, 1.74], yaw: -0.1, pitch: 0.03, pool: 1.6 } },
  { t: 2.02, shot: { at: list(face(FIRST + TRAVEL - 0.44, 1.29)), span: [1.74, 1.78], yaw: -0.11, pitch: 0.03, pool: 1.6 } },
  { t: 2.42, shot: { at: list(face(0, 1.13)), span: [3.95, 2.65], yaw: 0.1, pitch: 0.05 } },
  { t: 2.8, shot: { at: list(face(0, 1.06)), span: [3.8, 2.45], yaw: 0.04, pitch: 0.04 } },
  { t: 3, shot: { at: list(face(0, 1.05)), span: [3.76, 2.42], yaw: 0.02, pitch: 0.04 } },
] as const

/** The plate's light, the grey of its scale, and the accent of a measured joint. */
const MINT = '#dcfff0'
const GREY = '#8fa3a8'
const AMBER = '#ffb24a'

/** Spaced capitals centred on (x, y), the way a plate is lettered. */
function caps(g: CanvasRenderingContext2D, text: string, x: number, y: number, px: number, tracking = 0.14, weight = 600) {
  g.font = `${weight} ${px}px ${FONT.mono}`
  g.textBaseline = 'middle'
  g.textAlign = 'left'
  const gap = px * tracking
  const widths = Array.from(text, (c) => g.measureText(c).width)
  let at = x - (widths.reduce((sum, w) => sum + w, 0) + gap * (text.length - 1)) / 2
  Array.from(text).forEach((c, i) => {
    g.fillText(c, at, y)
    at += widths[i] + gap
  })
}

/** Paints white lettering with a soft halo around it, so print on the plate glows a little. */
function glowing(g: CanvasRenderingContext2D, blur: number, paint: () => void) {
  g.fillStyle = '#fff'
  g.shadowColor = 'rgba(255, 255, 255, 0.5)'
  g.shadowBlur = blur
  paint()
  g.shadowBlur = 0
  paint()
}

const scene: IslandFactory = (ctx) => {
  const world = createWorld(ctx, {
    look: {
      keyFrom: [-0.35, 1, 0.5], key: '#eef5ff', keyPower: 1.6,
      sky: '#8fa7b6', ground: '#262d33', fillPower: 0.45,
      boxFrom: [-0.65, 0.58, 0.49], box: '#cfeee4', boxPower: 1.1, room: 0.9,
      backdrop: '#000000', fog: [16, 44], ao: [0, 0.3, 0.4], poolDim: 0.45,
    },
    home: HOME,
    knots: KNOTS,
    atlas: [2048, 512],
  })
  const { atlas } = world

  const emulsion = world.surface({ color: '#020303', style: 'flat' })
  const glass = world.surface({ color: '#0a1210', opacity: 0.03, roughness: 0.06, coat: 0.5, shadow: 0 })
  const edge = world.surface({ color: '#1d4a3f', roughness: 0.2, coat: 0.8, emissive: '#2f8a70', glow: 0.2, shadow: 0.4 })
  const steel = world.surface({ color: '#4d545b', pattern: 'brushed', scale: 3, roughness: 0.34, metalness: 0.45, bump: 0.12 })
  const nickel = world.surface({ color: '#cdd3d8', roughness: 0.28, metalness: 0.55 })
  const knurled = world.surface({ color: '#c3cad0', pattern: 'knurl', scale: 26, roughness: 0.36, metalness: 0.5, bump: 0.8 })
  const iron = world.surface({ color: '#2b3035', pattern: 'powder', scale: 1.4, roughness: 0.5, coat: 0.15, bump: 0.5 })

  // The plate: a slab of glass with ground edges, one corner clipped and three notches cut beside it, and a black
  // emulsion on its back. The picture lies on the emulsion and is seen through the glass.
  const plate = new THREE.Group()
  plate.applyMatrix4(FACE)
  world.scene.add(plate)
  const on = <T extends THREE.Object3D>(object: T, u: number, v: number, w = 0) => {
    object.position.set(u, v, w)
    plate.add(object)
    return object
  }
  const HALF = PLATE_W / 2
  const ROUND = 0.03
  const outline = new THREE.Shape()
  outline.moveTo(-HALF + ROUND, 0)
  outline.lineTo(HALF - ROUND, 0)
  outline.quadraticCurveTo(HALF, 0, HALF, ROUND)
  outline.lineTo(HALF, PLATE_H - CLIP)
  outline.lineTo(HALF - CLIP, PLATE_H)
  for (const u of NOTCHES) {
    outline.lineTo(u + NOTCH, PLATE_H)
    outline.absarc(u, PLATE_H, NOTCH, 0, Math.PI, true)
  }
  outline.lineTo(-HALF + ROUND, PLATE_H)
  outline.quadraticCurveTo(-HALF, PLATE_H, -HALF, PLATE_H - ROUND)
  outline.lineTo(-HALF, ROUND)
  outline.quadraticCurveTo(-HALF, 0, -HALF + ROUND, 0)
  on(world.mesh(new THREE.ExtrudeGeometry(outline, { depth: 0.012, bevelEnabled: false, curveSegments: 8 }).translate(0, 0, -0.012), emulsion), 0, 0)
  // The slab's faces are clear and its ground edges are not, so the geometry's two groups take two surfaces.
  const slab = world.keep(new THREE.ExtrudeGeometry(outline, { depth: THICK - BEVEL * 2, bevelEnabled: true, bevelSize: BEVEL, bevelThickness: BEVEL, bevelOffset: -BEVEL, bevelSegments: 2, curveSegments: 8 }).translate(0, 0, BEVEL))
  const pane = on(world.bare(new THREE.Mesh(slab, [glass, edge])), 0, 0)
  pane.renderOrder = 6

  // The stand: two cast iron feet tied by a steel rod. Each foot grips the plate's lower edge between two jaws, and
  // a knurled screw on the front jaw holds it.
  const FEET = [-1.2, 1.2]
  const knobs = world.instances(new THREE.CylinderGeometry(0.055, 0.055, 0.07, 40).rotateX(Math.PI / 2), knurled, FEET.length)
  const domes = world.instances(new THREE.CylinderGeometry(0.032, 0.04, 0.016, 24).rotateX(Math.PI / 2), nickel, FEET.length)
  const placed = new THREE.Object3D()
  FEET.forEach((u, i) => {
    const foot = world.box(0.38, 0.09, 0.62, iron, 0.014)
    foot.position.set(u, 0.045, -0.02)
    world.scene.add(foot)
    on(world.box(0.34, 0.4, 0.09, iron, 0.014), u, 0.11, -0.012 - 0.05)
    on(world.box(0.34, 0.24, 0.07, iron, 0.014), u, 0.03, THICK + 0.04)
    placed.position.set(u, 0.06, THICK + 0.11)
    placed.updateMatrix()
    knobs.setMatrixAt(i, placed.matrix)
    placed.position.z = THICK + 0.152
    placed.updateMatrix()
    domes.setMatrixAt(i, placed.matrix)
  })
  plate.add(knobs, domes)
  const rod = world.mesh(new THREE.CylinderGeometry(0.016, 0.016, FEET[1] - FEET[0], 16).rotateZ(Math.PI / 2), steel)
  rod.position.set(0, 0.05, -0.24)
  world.scene.add(rod)

  // The scale: the picture's border, a faint grid with a line at every station, the ground line with its ticks and
  // chequered bar, a height scale up both sides, crop marks, and registration targets.
  const at = (u: number, v: number) => new THREE.Vector3(u, v, LIFT)
  const rules = world.ink({ capacity: 260, color: GREY, width: 0.0045, blend: 'light' })
  rules.mesh.renderOrder = 1
  plate.add(rules.mesh)
  rules.line([at(-EDGE, BOTTOM), at(EDGE, BOTTOM), at(EDGE, TOP), at(-EDGE, TOP)], { closed: true, alpha: 0.42 })
  for (let u = -1.5; u <= 1.5001; u += STEP) rules.line([at(u, GROUND), at(u, TOP)], { alpha: 0.15 })
  for (let v = GROUND + 0.25; v < TOP - 0.1; v += 0.25) rules.line([at(-EDGE, v), at(EDGE, v)], { alpha: 0.15 })
  rules.line([at(-EDGE, GROUND), at(EDGE, GROUND)], { alpha: 0.85, width: 1.5 })
  for (let i = -30; i <= 30; i++) rules.line([at(i * 0.05, GROUND), at(i * 0.05, GROUND - (i % 5 === 0 ? 0.04 : 0.02))], { alpha: 0.55 })
  for (let k = 0; k < 12; k++) rules.line([at(-1.5 + k * 0.25 + 0.012, GROUND - 0.075), at(-1.5 + k * 0.25 + 0.113, GROUND - 0.075)], { alpha: 0.5, width: 3.2 })
  for (let k = 0; GROUND + k * 0.05 < TOP - 0.02; k++) {
    const v = GROUND + k * 0.05
    const reach = k % 5 === 0 ? 0.05 : 0.025
    rules.line([at(-EDGE, v), at(-EDGE + reach, v)], { alpha: 0.55 })
    rules.line([at(EDGE, v), at(EDGE - reach, v)], { alpha: 0.55 })
  }
  for (const su of [-1, 1]) {
    for (const [v, sv] of [[BOTTOM, -1], [TOP, 1]]) {
      rules.line([at(su * (EDGE + 0.015), v), at(su * (EDGE + 0.065), v)], { alpha: 0.6 })
      rules.line([at(su * EDGE, v + sv * 0.015), at(su * EDGE, v + sv * 0.065)], { alpha: 0.6 })
    }
  }
  const target = (u: number, v: number, r: number) => {
    rules.line(Array.from({ length: 16 }, (_, k) => at(u + Math.cos((k / 16) * Math.PI * 2) * r, v + Math.sin((k / 16) * Math.PI * 2) * r)), { closed: true, alpha: 0.6 })
    rules.line([at(u - r * 1.7, v), at(u + r * 1.7, v)], { alpha: 0.6 })
    rules.line([at(u, v - r * 1.7), at(u, v + r * 1.7)], { alpha: 0.6 })
  }
  target(0, 2.205, 0.026)
  target(-1.45, 0.24, 0.036)
  target(1.45, 0.24, 0.036)
  rules.line([at(-0.95, 0.085), at(0.95, 0.085)], { alpha: 0.3 })

  // Print: every piece of lettering is a quad on one mesh. A quad's vertex colours set how bright its print is.
  const DIM = linear('#60756f')
  const LATENT = linear('#1d2523')
  const LIT = linear('#e6fff4')
  const UNSET = linear('#33403d')
  const SET = linear('#a3bdb5')
  const prints: THREE.BufferGeometry[] = []
  let printed = 0
  const print = (region: Region, width: number, u: number, v: number, tint: readonly number[], columns = 1) => {
    const quad = atlas.fit(new THREE.PlaneGeometry(width, (width * region.h) / region.w, columns, 1), region)
    quad.translate(u, v, LIFT)
    const count = quad.getAttribute('position').count
    const colours = new Float32Array(count * 3)
    for (let i = 0; i < count; i++) colours.set(tint, i * 3)
    quad.setAttribute('color', new THREE.BufferAttribute(colours, 3))
    prints.push(quad)
    printed += count
    return { first: printed - count, count, columns }
  }
  const lettered = (text: string, px: number, size: number) => {
    const pad = Math.round(px * 0.9)
    const region = atlas.draw(Math.round(text.length * px * 0.75) + pad * 2, px * 2, (g, w, h) => {
      glowing(g, px * 0.3, () => caps(g, text, w / 2, h / 2 + px * 0.05, px))
    })
    return { region, width: (region.w * size) / px, inset: (pad * size) / px }
  }
  // The caption along the lower edge, which the last act lights.
  const COLUMNS = 48
  const first = lettered('95.4% MEAN ACCURACY · CONTROLLED VIDEO TRIALS', 54, 0.07)
  const second = lettered('CS & IT-CSCP 2024 · FIRST AUTHOR', 54, 0.056)
  const captions = [print(first.region, first.width, 0, 0.315, LATENT, COLUMNS), print(second.region, second.width, 0, 0.17, LATENT, COLUMNS)]
  // The plate's own lettering along the upper edge.
  const lab = lettered('SOFTCOM LAB · CAL POLY POMONA', 40, 0.04)
  const dates = lettered('JUN 2023 · AUG 2024', 40, 0.04)
  print(lab.region, lab.width, -1.55 + lab.width / 2 - lab.inset, 2.205, DIM)
  print(dates.region, dates.width, 1.55 - dates.width / 2 + dates.inset, 2.205, DIM)
  // The numerals: ten digits and a degree sign, one cell each.
  const CELLS = 11
  const CELL = { w: 56, h: 88, px: 64 }
  const strip = atlas.draw(CELLS * CELL.w, CELL.h, (g, _w, h) => {
    g.font = `600 ${CELL.px}px ${FONT.mono}`
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    for (let k = 0; k < CELLS; k++) {
      g.save()
      g.beginPath()
      g.rect(k * CELL.w, 0, CELL.w, h)
      g.clip()
      glowing(g, 7, () => g.fillText(k < 10 ? String(k) : '°', (k + 0.5) * CELL.w, h / 2 + 4))
      g.restore()
    }
  })
  const cell = (k: number): Region => ({ u0: lerp(strip.u0, strip.u1, k / CELLS), u1: lerp(strip.u0, strip.u1, (k + 1) / CELLS), v0: strip.v0, v1: strip.v1, w: CELL.w, h: CELL.h })
  // Each station is numbered under the ground line. A number lights when its exposure is made.
  const NUMERAL = 0.04
  const numerals = Array.from({ length: STATIONS }, (_, j) => {
    const digits = String(j + 1)
    const advance = NUMERAL * 0.64
    const u = FIRST + j * STEP - ((digits.length - 1) * advance) / 2
    const ranges = Array.from(digits, (digit, d) => print(cell(Number(digit)), (NUMERAL * CELL.w) / CELL.px, u + d * advance, GROUND - 0.138, UNSET))
    return { first: ranges[0].first, count: ranges.length * ranges[0].count }
  })
  const lettering = world.bare(world.mesh(mergeGeometries(prints), world.surface({ color: '#000000', map: atlas.texture, mapMode: 'decal', ink: '#ffffff', style: 'flat', decal: true })))
  lettering.renderOrder = 4
  plate.add(lettering)
  for (const quad of prints) quad.dispose()
  const tints = lettering.geometry.getAttribute('color') as THREE.BufferAttribute
  tints.setUsage(THREE.DynamicDrawUsage)

  // The angle readouts: two numbers of up to three digits and a degree sign, laid beside their joints every frame.
  const READOUTS = MEASURES.length
  const GLYPHS = 4
  const DEGREES = 0.05
  const GLYPH_W = (DEGREES * CELL.w) / CELL.px
  const GLYPH_H = (DEGREES * CELL.h) / CELL.px
  const ADVANCE = DEGREES * 0.64
  const readGeometry = world.keep(new THREE.BufferGeometry())
  const readAt = new THREE.BufferAttribute(new Float32Array(READOUTS * GLYPHS * 12), 3).setUsage(THREE.DynamicDrawUsage)
  const readUv = new THREE.BufferAttribute(new Float32Array(READOUTS * GLYPHS * 8), 2).setUsage(THREE.DynamicDrawUsage)
  const readTint = new THREE.BufferAttribute(new Float32Array(READOUTS * GLYPHS * 12), 3)
  const WARM = linear(AMBER)
  for (let i = 0; i < readTint.count; i++) readTint.setXYZ(i, WARM[0], WARM[1], WARM[2])
  const readNormal = new THREE.BufferAttribute(new Float32Array(READOUTS * GLYPHS * 12), 3)
  const readIndex: number[] = []
  for (let q = 0; q < READOUTS * GLYPHS; q++) {
    readIndex.push(q * 4, q * 4 + 1, q * 4 + 2, q * 4, q * 4 + 2, q * 4 + 3)
    for (let c = 0; c < 4; c++) readNormal.setXYZ(q * 4 + c, 0, 0, 1)
  }
  readGeometry.setAttribute('position', readAt)
  readGeometry.setAttribute('uv', readUv)
  readGeometry.setAttribute('color', readTint)
  readGeometry.setAttribute('normal', readNormal)
  readGeometry.setIndex(readIndex)
  const readout = world.bare(new THREE.Mesh(readGeometry, lettering.material))
  readout.renderOrder = 4
  readout.frustumCulled = false
  plate.add(readout)
  /**
   * Writes readout `r` as `degrees` centred on (u, v), at `size` of its full size. A value under 100 needs three
   * glyphs, and the unused fourth quad collapses to a point.
   */
  const writeDegrees = (r: number, degrees: number, u: number, v: number, size: number) => {
    const long = degrees >= 100
    const advance = ADVANCE * size
    let x = u - ((long ? 4 : 3) * advance) / 2 + advance / 2
    for (let g = 0; g < GLYPHS; g++) {
      const q = (r * GLYPHS + g) * 4
      const place = long ? g : g + 1
      const which = place === 0 ? Math.floor(degrees / 100) : place === 1 ? Math.floor(degrees / 10) % 10 : place === 2 ? degrees % 10 : place === 3 ? 10 : -1
      const w = which < 0 ? 0 : (GLYPH_W / 2) * size
      const h = which < 0 ? 0 : (GLYPH_H / 2) * size
      readAt.setXYZ(q, x - w, v - h, LIFT)
      readAt.setXYZ(q + 1, x + w, v - h, LIFT)
      readAt.setXYZ(q + 2, x + w, v + h, LIFT)
      readAt.setXYZ(q + 3, x - w, v + h, LIFT)
      if (which >= 0) {
        const u0 = lerp(strip.u0, strip.u1, which / CELLS)
        const u1 = lerp(strip.u0, strip.u1, (which + 1) / CELLS)
        readUv.setXY(q, u0, strip.v0)
        readUv.setXY(q + 1, u1, strip.v0)
        readUv.setXY(q + 2, u1, strip.v1)
        readUv.setXY(q + 3, u0, strip.v1)
        x += advance
      }
    }
    readAt.needsUpdate = true
    readUv.needsUpdate = true
  }

  // The exposures: the figure's pose at every station, drawn once and faded in as the repetition passes it.
  const rel = new Float32Array((KEYPOINTS + 1) * 2)
  const PER = BONES.length + KEYPOINTS
  const trail = world.ink({ capacity: STATIONS * PER, color: MINT, width: 0.007, blend: 'light', power: 1, halo: 1.6 })
  trail.mesh.renderOrder = 2
  plate.add(trail.mesh)
  const trailBright = new Float32Array(PER)
  BONES.forEach((bone, k) => { trailBright[k] = bone[2] })
  trailBright.set(KEYPOINT_BRIGHT, BONES.length)
  const trailAt: number[] = []
  for (let j = 0; j < STATIONS; j++) {
    pose(j / (STATIONS - 1), rel)
    const u = FIRST + j * STEP
    const joint = (i: number) => at(u + rel[i * 2], GROUND + rel[i * 2 + 1])
    trailAt.push(trail.count)
    for (const [a, b] of BONES) trail.line([joint(a), joint(b)], { alpha: 0 })
    for (let i = 0; i < KEYPOINTS; i++) trail.dot(joint(i), { width: i === 0 ? 4.4 : 2.4, alpha: 0 })
  }
  const FRESH = 0.62
  const AGED = 0.26
  const DEVELOPED = 0.46

  // The live figure: bones, keypoints, an amber point over each keypoint for the scan and the measured joints, a
  // glow for the hovered keypoint, the scan line, and the two angle arcs.
  const ARC = 12
  const ARC_R = 0.075
  const live = world.ink({ capacity: BONES.length + KEYPOINTS * 2 + 2 + READOUTS * ARC, color: MINT, width: 0.0068, blend: 'light', power: 1.15, halo: 2.4 })
  live.mesh.renderOrder = 3
  plate.add(live.mesh)
  // A stroke is a quad that faces the screen at one depth across its width, so on the leaning plate a wide glow
  // would sink into the emulsion along one side. Everything these inks draw lies on the plate, so they skip the
  // depth test.
  for (const ink of [rules, trail, live]) (ink.mesh.material as THREE.Material).depthTest = false
  const origin = at(0, 0)
  const boneAt = BONES.map(() => live.line([origin, origin]))
  const dotAt = Array.from({ length: KEYPOINTS }, (_, i) => live.dot(origin, { width: i === 0 ? 5.6 : 3.3 }))
  const amberAt = Array.from({ length: KEYPOINTS }, (_, i) => live.dot(origin, { width: i === 0 ? 5.8 : 3.7, color: AMBER, alpha: 0 }))
  const hoverAt = live.dot(origin, { width: 8.5, alpha: 0 })
  const scanAt = live.line([origin, origin], { width: 0.55, color: GREY, alpha: 0 })
  const arcAt = MEASURES.map(() => live.line(Array.from({ length: ARC + 1 }, () => origin), { width: 0.85, color: AMBER, alpha: 0 }))
  const measured = new Float32Array(KEYPOINTS)
  for (const [joint] of MEASURES) measured[joint] = 1
  /** The scan line's v as the arrival starts and ends: above the head, and below the feet. */
  const SCAN: [number, number] = [GROUND + STATURE * 0.93 + 0.14, GROUND - 0.14]

  // Naming: one panel per keypoint, in the story's order. Only the keypoint under the pointer shows its label, or
  // the one last pressed when there is no pointer to hover with.
  const UP = new THREE.Vector3(0, 1, 0).transformDirection(FACE)
  const RIGHT = new THREE.Vector3(1, 0, 0)
  const joints = Array.from({ length: KEYPOINTS }, () => new THREE.Vector3())
  for (let i = 0; i < KEYPOINTS; i++) world.panels.push(world.panel(joints[i], RIGHT, UP, 0, 0))
  /** How near a pointer and a press must be to a keypoint, as shares of half the frame's height. */
  const HOVER_REACH = 0.06
  const PRESS_REACH = 0.09
  /** A keypoint panel's half height in world units. The stage hangs the label about that far below the keypoint. */
  const LABEL_DROP = 0.05
  const projected = new THREE.Vector3()
  let aspect = 1
  let pressed = -1
  /** The keypoint within `reach` of a point in the frame, compared on the screen with the camera, or -1. */
  const nearest = (x: number, y: number, reach: number) => {
    let found = -1
    let best = reach
    for (let i = 0; i < KEYPOINTS; i++) {
      projected.copy(joints[i]).project(world.camera)
      const away = Math.hypot((projected.x - x) * aspect, projected.y - y)
      if (away < best) {
        best = away
        found = i
      }
    }
    return found
  }

  const anchorJoint = new THREE.Vector3()
  const anchorExposure = new THREE.Vector3()
  world.anchors.set('joint', anchorJoint)
  world.anchors.set('exposure', anchorExposure)
  world.anchors.set('sequence', face(FIRST + 3 * STEP - 0.1, GROUND + STATURE * 0.36, LIFT))
  world.anchors.set('caption', face(-first.width / 2 + first.inset, 0.35, LIFT))

  const p = new THREE.Vector3()
  const q = new THREE.Vector3()
  const exposed = new Float32Array(STATIONS).fill(-1)
  const numbered = new Float32Array(STATIONS).fill(-1)
  const captioned = new Float32Array(captions.length).fill(-1)
  let station = FIRST

  /** Lays readout `r`'s arc and numerals at its joint from the pose in `rel`. They grow in with `level`. */
  const measure = (r: number, level: number) => {
    const joint = MEASURES[r][0]
    const ju = rel[joint * 2]
    const jv = rel[joint * 2 + 1]
    const from = Math.atan2(rel[MEASURES[r][1] * 2 + 1] - jv, rel[MEASURES[r][1] * 2] - ju)
    let sweep = Math.atan2(rel[MEASURES[r][2] * 2 + 1] - jv, rel[MEASURES[r][2] * 2] - ju) - from
    if (sweep > Math.PI) sweep -= Math.PI * 2
    if (sweep < -Math.PI) sweep += Math.PI * 2
    for (let k = 0; k < ARC; k++) {
      const a = from + (sweep * k) / ARC
      const b = from + (sweep * (k + 1)) / ARC
      p.set(station + ju + Math.cos(a) * ARC_R, GROUND + jv + Math.sin(a) * ARC_R, LIFT)
      q.set(station + ju + Math.cos(b) * ARC_R, GROUND + jv + Math.sin(b) * ARC_R, LIFT)
      live.move(arcAt[r] + k, p, q)
      live.fade(arcAt[r] + k, level)
    }
    const middle = from + sweep / 2
    writeDegrees(r, Math.round((Math.abs(sweep) * 180) / Math.PI), station + ju - Math.cos(middle) * NUMERALS_AT[r], GROUND + jv - Math.sin(middle) * NUMERALS_AT[r] * 0.9, level)
  }

  return world.finish((state) => {
    const { frame } = state
    const journey = frame.mode === 'journey'
    const arrival = state.act('arrival')
    const work = state.act('work')
    const impact = state.act('impact')

    // The repetition's clock. On the journey the scroll scrubs it with the ease the camera tracks it with. In a row
    // the finished plate rests at the end, and the bright figure follows the pointer along the stations.
    const rep = journey ? smoother(ramp(work, SCRUB[0], SCRUB[1])) : lerp(1, clamp01(0.5 + frame.tiltX * 0.95), frame.hover)
    station = FIRST + rep * TRAVEL
    pose(rep, rel)

    // The arrival's scan runs down the figure. A bone brightens once the line has passed it, and a keypoint flares
    // amber as the line crosses it.
    const scan = journey ? ramp(arrival, 0.08, 0.56) : 1
    const scanV = lerp(SCAN[0], SCAN[1], scan)
    const sweeping = Math.min(1, scan * 8, (1 - scan) * 8)
    const measuring = journey ? glide(state.clock, 0.86, 1.08) : 1
    for (let k = 0; k < BONES.length; k++) {
      const bone = BONES[k]
      p.set(station + rel[bone[0] * 2], GROUND + rel[bone[0] * 2 + 1], LIFT)
      q.set(station + rel[bone[1] * 2], GROUND + rel[bone[1] * 2 + 1], LIFT)
      live.move(boneAt[k], p, q)
      live.fade(boneAt[k], bone[2] * lerp(0.22, 1, clamp01(((p.y + q.y) / 2 - scanV) / 0.12)))
    }
    for (let i = 0; i < KEYPOINTS; i++) {
      p.set(station + rel[i * 2], GROUND + rel[i * 2 + 1], LIFT)
      const flare = sweeping * Math.max(0, 1 - Math.abs(p.y - scanV) / 0.07)
      const amber = Math.max(flare, measured[i] * measuring)
      live.move(dotAt[i], p, p)
      live.fade(dotAt[i], KEYPOINT_BRIGHT[i] * (1 - 0.85 * amber))
      live.move(amberAt[i], p, p)
      live.fade(amberAt[i], amber)
      joints[i].copy(p).applyMatrix4(FACE)
    }
    p.set(station - 0.42, scanV, LIFT)
    q.set(station + 0.42, scanV, LIFT)
    live.move(scanAt, p, q)
    live.fade(scanAt, 0.6 * sweeping)

    // The measured angles, from the keypoints as the plate records them.
    for (let r = 0; r < READOUTS; r++) measure(r, measuring)

    // The exposures. One appears just behind the figure as it leaves a station and dims with age, and the last act
    // develops them all to one level. The last station's exposure shows only while the figure is away from it.
    const finished = journey ? glide(impact, 0.02, 0.36) : 1
    let tinted = false
    for (let j = 0; j < STATIONS; j++) {
      const age = rep - j / (STATIONS - 1)
      let level = DEVELOPED
      if (j === STATIONS - 1) level = journey ? 0 : DEVELOPED * ramp(-age, 0.01, 0.06)
      else if (journey) level = ramp(age, 0.006, 0.05) * lerp(lerp(AGED, FRESH, Math.exp(-age * 7)), DEVELOPED, finished)
      if (Math.abs(level - exposed[j]) > 5e-4) {
        exposed[j] = level
        for (let n = 0; n < PER; n++) trail.fade(trailAt[j] + n, trailBright[n] * level)
      }
      const set = journey ? (j === 0 ? 1 : ramp(age, -0.03, 0.01)) : 1
      // The levels are stored in 32 bits, so each comparison rounds the same way.
      if (Math.fround(set) !== numbered[j]) {
        numbered[j] = set
        for (let n = 0; n < numerals[j].count; n++) tints.setXYZ(numerals[j].first + n, lerp(UNSET[0], SET[0], set), lerp(UNSET[1], SET[1], set), lerp(UNSET[2], SET[2], set))
        tinted = true
      }
    }

    // The caption lights from left to right, one line after the other.
    for (let c = 0; c < captions.length; c++) {
      const lit = journey ? ramp(impact, 0.28 + c * 0.2, 0.56 + c * 0.2) : 1
      if (Math.fround(lit) === captioned[c]) continue
      captioned[c] = lit
      const range = captions[c]
      for (let n = 0; n < range.count; n++) {
        const along = (n % (range.columns + 1)) / range.columns
        const glow = smooth((lit * 1.2 - along) / 0.2)
        tints.setXYZ(range.first + n, lerp(LATENT[0], LIT[0], glow), lerp(LATENT[1], LIT[1], glow), lerp(LATENT[2], LIT[2], glow))
      }
      tinted = true
    }
    if (tinted) tints.needsUpdate = true

    // The keypoint under the pointer shows its name and a glow. Without a pointer, the keypoint last pressed does.
    aspect = frame.aspect
    if (!journey) pressed = -1
    const hovered = !journey ? -1 : frame.pointer.inside ? nearest(frame.pointer.x, frame.pointer.y, HOVER_REACH) : pressed
    for (let i = 0; i < KEYPOINTS; i++) {
      const panel = world.panels[i]
      panel.opacity = i === hovered ? 1 : 0
      if (i !== hovered) continue
      panel.center.copy(joints[i])
      for (let c = 0; c < panel.corners.length; c++) panel.corners[c].copy(joints[i])
      panel.halfH = LABEL_DROP
    }
    if (hovered >= 0) {
      p.set(station + rel[hovered * 2], GROUND + rel[hovered * 2 + 1], LIFT)
      live.move(hoverAt, p, p)
    }
    live.fade(hoverAt, hovered >= 0 ? 0.45 : 0)

    // The callouts point at the measured elbow and at the exposures just behind the figure.
    anchorJoint.copy(joints[MEASURES[0][0]])
    anchorExposure.set(Math.max(FIRST, station - STEP * 2), GROUND + STATURE * 0.3, LIFT).applyMatrix4(FACE)
  }, {
    // A press on a keypoint names it, which is how a touch screen hovers. A press elsewhere clears the name.
    press(ndc) {
      pressed = nearest(ndc.x, ndc.y, PRESS_REACH)
      return pressed >= 0
    },
  })
}

export default scene
