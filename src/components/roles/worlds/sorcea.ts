/**
 * The Sorcea world: the app as a cosmetics still life. On a terrazzo slab sit a pressed-powder palette whose
 * eighteen pans are a CIELAB ramp of foundation shades, a ceramic swatch tile, a photo card under a brass loupe, a
 * phone showing the app, a rack of glass tubes, a rail of glass beads, a dropper bottle of serum, and an open jar
 * of cream.
 *
 * In a row the still life rests with the default skin tone matched. On the journey page the arrival shows the whole
 * slab before the match. The work act carries the loupe onto the portrait, where it samples the skin tone. The
 * palette answers: the pans closest to the tone by Delta-E rise in rank order, a brass ring lands on the best match,
 * and a smear of that shade is drawn across the tile. The last act moves to the phone. The tubes fill together as
 * the homepage loads in parallel, the screen steps through the app's screens, and the beads slide along their rail
 * one per keystroke, of which only the two that end a pause light as requests. Every motion follows the scroll,
 * except the short ease after the visitor chooses another skin tone.
 */
import * as THREE from 'three'
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { approach, glide, lerp, linear, mulberry32 } from '../worldkit/math'
import { FONT, type Region } from '../worldkit/text'
import type { Shot } from '../worldkit/rig'
import { createWorld } from '../worldkit/world'
import type { IslandFactory } from '../types'

type Triple = [number, number, number]

/** The D65 white point CIELAB measures against, and the knee of its transfer curve. */
const WHITE: Triple = [0.95047, 1, 1.08883]
const KNEE = 6 / 29

/** A CIELAB colour as linear-light sRGB, kept inside the gamut. */
function labToLinear([l, a, b]: Triple): Triple {
  const open = (t: number) => (t > KNEE ? t * t * t : 3 * KNEE * KNEE * (t - 4 / 29))
  const fy = (l + 16) / 116
  const x = WHITE[0] * open(fy + a / 500)
  const y = WHITE[1] * open(fy)
  const z = WHITE[2] * open(fy - b / 200)
  const fit = (c: number) => Math.min(1, Math.max(0, c))
  return [fit(3.2404542 * x - 1.5371385 * y - 0.4985314 * z), fit(-0.969266 * x + 1.8760108 * y + 0.041556 * z), fit(0.0556434 * x - 0.2040259 * y + 1.0572252 * z)]
}

/** A linear-light sRGB colour as CIELAB. */
function linearToLab([r, g, b]: Triple): Triple {
  const fold = (t: number) => (t > KNEE * KNEE * KNEE ? Math.cbrt(t) : t / (3 * KNEE * KNEE) + 4 / 29)
  const fx = fold((0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / WHITE[0])
  const fy = fold((0.2126729 * r + 0.7151522 * g + 0.072175 * b) / WHITE[1])
  const fz = fold((0.0193339 * r + 0.119192 * g + 0.9503041 * b) / WHITE[2])
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)]
}

/** Delta-E: the distance between two colours in CIELAB. */
const deltaE = (p: Triple, q: Triple) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])

/** The palette's pans: six steps of lightness by three undertones, as CIELAB and as linear-light sRGB. */
const COLS = 6
const ROWS = 3
const PANS = COLS * ROWS
const SHADES = Array.from({ length: PANS }, (_, i) => {
  const row = Math.floor(i / COLS)
  const t = (i % COLS) / (COLS - 1)
  // Chroma is fullest in the middle of the ramp, as it is in skin. The undertone turns the hue from rose to gold.
  const chroma = 17 + 15 * Math.sin(Math.PI * 0.85 * Math.pow(t, 0.8)) + (row - 1) * 2.5
  const hue = ((48 + 9.5 * row + 2 * (1 - t)) * Math.PI) / 180
  const lab: Triple = [lerp(87, 33, t), chroma * Math.cos(hue), chroma * Math.sin(hue)]
  return { lab, rgb: labToLinear(lab) }
})
/** The skin tone sampled before the visitor chooses one. */
const DEFAULT_TONE = '#D2A07C'
/** How far each of the five closest pans rises, best match first. */
const LIFTS = [0.12, 0.085, 0.056, 0.034, 0.016]

/** Where each prop stands on the slab, whose top is y = 0, and how far it is turned around y. */
const PALETTE = { x: -0.95, z: 0.5, turn: 0.06 }
const TILE = { x: 0.52, z: -0.12, turn: 0.1 }
const CARD = { x: 0.64, z: 0.88, turn: 0.25 }
const PHONE = { x: -1.2, z: -0.88, turn: 0.36, lean: 0.3 }
const RACK = { x: -0.3, z: -1.05, turn: 0.2 }
const RAIL = { x: -1.0, z: -0.36, turn: 0.24 }
const BOTTLE = { x: 0.72, z: -1.02 }
const JAR = { x: 1.38, z: -0.72 }
const LID = { x: 1.58, z: 0.42, turn: 0.45 }
const SPATULA = { x: 1.66, z: 1.02, turn: -0.5 }

/** The palette's tray, its wells, and its pans, in the palette's own coordinates. */
const TRAY = { w: 1.76, d: 1.06, sole: 0.03, top: 0.086 }
const PITCH = 0.272
const WELL = 0.122
const TIN = { r: 0.116, h: 0.19, top: 0.08 }
const panX = (pan: number) => ((pan % COLS) - (COLS - 1) / 2) * PITCH
const panZ = (pan: number) => (Math.floor(pan / COLS) - (ROWS - 1) / 2) * PITCH - 0.065
/** Where the marker ring lies on the slab before it lands, in the palette's coordinates. */
const RING_REST = { x: 0.45, z: 0.74 }

/** The phone: its body, and a screen with the screenshots' proportions. */
const SCREEN = { w: 0.74, h: (0.74 * 1080) / 527 }
const BODY = { w: 0.8, h: (0.74 * 1080) / 527 + 0.072, t: 0.07 }
const SCREENS = ['/sorcea/home.webp', '/sorcea/search.webp', '/sorcea/score.webp', '/sorcea/compare.webp']
/** The photo card and the loupe: the card's size, the photo on it, and the point the loupe samples. */
const PHOTO = { w: 0.74, d: 0.9, side: 0.64, z: -0.08 }
const SAMPLE = { x: -0.075, z: -0.095 }
/** The loupe's rim, where it lies beside the card, and how its handle is turned there and on the portrait. */
const LOUPE = { ring: 0.125, tube: 0.018, restX: 0.56, restZ: -0.12, restTurn: -1.25, turn: -1.85 }

/** The rack's tubes and the rail's beads. */
const TUBES = 4
const TUBE = { pitch: 0.155, r: 0.05, foot: 0.09, column: 0.34 }
const BEADS = 7
const BEAD = { r: 0.05, pitch: 0.102, reach: 0.47, y: 0.14 }
/** When each keystroke's bead slides on the last act's clock, and when the two requests light. */
const KEYS = [0.47, 0.495, 0.52, 0.615, 0.637, 0.659, 0.681]
const KEY_SPAN = 0.03
const SENT: readonly (readonly [number, number])[] = [[2, 0.565], [6, 0.71]]
/** When each screen after the homepage pushes in on that clock. */
const PUSHES = [0, 0.37, 0.78, 0.88]
const PUSH_SPAN = 0.07

const HOME: Shot = { at: [0, 0.34, 0], span: [5.1, 3.5], yaw: 0.5, pitch: 0.5 }
const KNOTS = [
  { t: 0, shot: HOME },
  { t: 0.62, shot: { at: [-0.05, 0.28, 0.1], span: [4.3, 2.9], yaw: 0.24, pitch: 0.4 } },
  { t: 1.1, shot: { at: [CARD.x + 0.2, 0.03, CARD.z], span: [1.75, 1.2], yaw: 0.3, pitch: 0.9, pool: 1.3 } },
  { t: 1.4, shot: { at: [CARD.x + 0.02, 0.03, CARD.z - 0.05], span: [1.4, 1.0], yaw: 0.25, pitch: 0.94, pool: 1.3 } },
  { t: 1.6, shot: { at: [-0.28, 0.05, 0.4], span: [3.3, 1.75], yaw: -0.05, pitch: 0.68, pool: 2.1 } },
  { t: 1.92, shot: { at: [-0.3, 0.06, 0.38], span: [3.15, 1.66], yaw: -0.12, pitch: 0.62, pool: 2.1 } },
  { t: 2.16, shot: { at: [-0.72, 0.66, -0.75], span: [2.05, 1.85], yaw: 0.3, pitch: 0.3, pool: 1.3 } },
  { t: 2.42, shot: { at: [-0.68, 0.64, -0.78], span: [1.95, 1.78], yaw: 0.22, pitch: 0.27, pool: 1.3 } },
  { t: 2.6, shot: { at: [-0.76, 0.62, -0.72], span: [1.95, 1.78], yaw: 0.36, pitch: 0.33, pool: 1.3 } },
  { t: 2.78, shot: { at: [-0.74, 0.62, -0.72], span: [1.9, 1.74], yaw: 0.31, pitch: 0.31, pool: 1.3 } },
  { t: 2.96, shot: { at: [-0.7, 0.66, -0.76], span: [2.05, 1.85], yaw: 0.26, pitch: 0.26, pool: 1.3 } },
] as const

/** Traces a rectangle with rounded corners, centred on the origin, onto `path`. */
function trace<T extends THREE.Path>(path: T, w: number, h: number, r: number): T {
  const x = -w / 2
  const y = -h / 2
  path.moveTo(x + r, y)
  path.lineTo(x + w - r, y)
  path.absarc(x + w - r, y + r, r, -Math.PI / 2, 0, false)
  path.lineTo(x + w, y + h - r)
  path.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2, false)
  path.lineTo(x + r, y + h)
  path.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI, false)
  path.lineTo(x, y + r)
  path.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5, false)
  return path
}
const rounded = (w: number, h: number, r: number) => trace(new THREE.Shape(), w, h, r)

/**
 * A shape extruded from z = 0 to z = `height` with rounded edges. Its sides and edges shade smooth and its two
 * faces shade flat, so a lacquered face reflects the lamp evenly.
 */
function extrude(shape: THREE.Shape, height: number, bevel: number, curve = 16): THREE.BufferGeometry {
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: height - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 2, curveSegments: curve })
  // The crease pass matches vertices on a grid of a hundredth of a unit, which is coarser than these edges, so
  // the shape is enlarged for the pass.
  geometry.scale(20, 20, 20)
  toCreasedNormals(geometry, 0.7)
  geometry.scale(0.05, 0.05, 0.05)
  const position = geometry.getAttribute('position')
  const normal = geometry.getAttribute('normal')
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const c = new THREE.Vector3()
  for (let i = 0; i < position.count; i += 3) {
    a.fromBufferAttribute(position, i)
    b.fromBufferAttribute(position, i + 1).sub(a)
    c.fromBufferAttribute(position, i + 2).sub(a)
    b.cross(c).normalize()
    if (Math.abs(b.z) > 0.999) for (let k = 0; k < 3; k++) normal.setXYZ(i + k, 0, 0, Math.sign(b.z))
  }
  return geometry.translate(0, 0, bevel)
}

/** An extruded shape lying on y = 0, with the shape's y toward the back. */
const lying = (shape: THREE.Shape, height: number, bevel: number, curve?: number) => extrude(shape, height, bevel, curve).rotateX(-Math.PI / 2)

/** A profile turned around y. Points are [radius, y], running up the outside of the form. */
const lathe = (profile: readonly (readonly [number, number])[], segments = 48) => new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segments)

/** The cream's surface: a disc that rises to a peak along one spiral ridge, the way a spatula leaves it. */
function swirl(radius: number, height: number): THREE.BufferGeometry {
  const RINGS = 30
  const SIDES = 72
  const position: number[] = []
  const index: number[] = []
  for (let i = 0; i <= RINGS; i++) {
    const r = i / RINGS
    for (let j = 0; j < SIDES; j++) {
      const angle = (j / SIDES) * Math.PI * 2
      const ridge = Math.pow(0.5 + 0.5 * Math.cos(angle - r * Math.PI * 2 * 1.35), 1.6)
      const y = Math.pow(1 - r * r, 1.5) * 0.34 + Math.pow(1 - r, 0.7) * Math.min(1, r * 6) * 0.5 * ridge + 0.4 * Math.exp(-(r * r) / 0.014)
      position.push(Math.sin(angle) * r * radius, y * height, Math.cos(angle) * r * radius)
    }
  }
  for (let i = 0; i < RINGS; i++) {
    for (let j = 0; j < SIDES; j++) {
      const a = i * SIDES + j
      const b = i * SIDES + ((j + 1) % SIDES)
      index.push(a, a + SIDES, b, b, a + SIDES, b + SIDES)
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  geometry.setIndex(index)
  geometry.computeVertexNormals()
  return geometry
}

/** Spaced capitals centred on (x, y), the way a foil stamp is set. */
function spaced(g: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, tracking: number, weight: number, family: string) {
  g.font = `${weight} ${size}px ${family}`
  g.textBaseline = 'middle'
  g.textAlign = 'left'
  const gap = size * tracking
  const widths = Array.from(text, (c) => g.measureText(c).width)
  let at = x - (widths.reduce((sum, w) => sum + w, 0) + gap * (text.length - 1)) / 2
  Array.from(text).forEach((c, i) => {
    g.fillText(c, at, y)
    at += widths[i] + gap
  })
}

/** A swatch stroke as coverage: a thick start that thins into dry streaks. */
function paintSmear(g: CanvasRenderingContext2D, w: number, h: number, seed: number) {
  const random = mulberry32(seed)
  g.strokeStyle = '#fff'
  g.fillStyle = '#fff'
  g.lineCap = 'round'
  for (let i = 0; i < 70; i++) {
    const off = (random() - 0.5) * 2
    const y = h * (0.5 + off * 0.3)
    const length = w * (0.5 + random() * 0.36) * (1 - off * off * 0.45)
    g.globalAlpha = 0.2 + random() * 0.5
    g.lineWidth = h * (0.04 + random() * 0.1)
    g.beginPath()
    g.moveTo(w * (0.09 + random() * 0.05), y)
    g.quadraticCurveTo(w * 0.4, y + (random() - 0.5) * h * 0.08, w * 0.09 + length, y + (random() - 0.5) * h * 0.1)
    g.stroke()
  }
  g.globalAlpha = 1
  g.beginPath()
  g.ellipse(w * 0.2, h * 0.5, w * 0.13, h * 0.33, 0, 0, Math.PI * 2)
  g.fill()
}

const scene: IslandFactory = (ctx) => {
  const world = createWorld(ctx, {
    look: {
      keyFrom: [-0.5, 0.9, 0.55], key: '#fff0e2', keyPower: 1.3,
      sky: '#f3e4de', ground: '#d9b8a8', fillPower: 0.6,
      boxFrom: [0.4, 0.7, -0.6], box: '#ffe9df', boxPower: 2.4,
      room: 2.2, backdrop: '#000000', fog: [14, 40], ao: [0, 0.2, 0.3], poolDim: 0.5,
    },
    home: HOME,
    knots: KNOTS,
    atlas: [2048, 800],
  })
  const { atlas } = world
  const pose = new THREE.Object3D()
  const tint = new THREE.Color()
  const stand = (at: { x: number; z: number; turn?: number }) => {
    const group = new THREE.Group()
    group.position.set(at.x, 0, at.z)
    group.rotation.y = at.turn ?? 0
    world.scene.add(group)
    return group
  }
  const put = <T extends THREE.Object3D>(parent: THREE.Object3D, object: T, x: number, y: number, z: number) => {
    object.position.set(x, y, z)
    parent.add(object)
    return object
  }
  /** Sets instance `index` of `mesh` to a position and a scale. */
  const seat = (mesh: THREE.InstancedMesh, index: number, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1) => {
    pose.position.set(x, y, z)
    pose.scale.set(sx, sy, sz)
    pose.updateMatrix()
    mesh.setMatrixAt(index, pose.matrix)
    mesh.instanceMatrix.needsUpdate = true
  }

  const terrazzo = world.surface({ color: '#ece3d8', tone: '#e2b3a2', third: '#cc9a80', pattern: 'terrazzo', scale: 7.5, roughness: 0.4, coat: 0.18, bump: 0.12, shadow: 0.8 })
  const brass = world.surface({ color: '#d4ae68', roughness: 0.24, metalness: 1 })
  const lacquer = world.surface({ color: '#f2e7d9', roughness: 0.3, coat: 0.75 })
  const ceramic = world.surface({ color: '#f5f1ea', roughness: 0.2, coat: 0.9 })
  const pressed = world.surface({ color: '#ffffff', pattern: 'powder', scale: 0.5, roughness: 0.95, bump: 0.35 })
  const plaster = world.surface({ color: '#e7b6a6', tone: '#dfa897', pattern: 'mottled', scale: 1, roughness: 0.92, bump: 0.04 })
  const paper = world.surface({ color: '#f6f1e8', tone: '#e9e0d2', pattern: 'paper', scale: 3, roughness: 0.85, bump: 0.2 })
  const glass = world.surface({ color: '#f4ecea', opacity: 0.13, roughness: 0.04, coat: 1, shadow: 0 })
  const frosted = world.surface({ color: '#f7ece8', opacity: 0.5, roughness: 0.55, coat: 0.15, shadow: 0.4 })
  const cream = world.surface({ color: '#fff5e8', roughness: 0.3, coat: 0.5, shadow: 0.6 })
  const coral = world.surface({ color: '#d98a70', roughness: 0.25, coat: 0.9 })
  const rubber = world.surface({ color: '#f1e6dc', roughness: 0.65 })
  const foil = world.surface({ color: '#000000', map: atlas.texture, mapMode: 'decal', ink: '#b08a45', roughness: 0.35, metalness: 0.6, decal: true })
  const swatch = { color: '#000000', map: atlas.texture, mapMode: 'decal', ink: '#ffffff', roughness: 0.45, coat: 0.25, decal: true } as const
  const flat = (geometry: THREE.BufferGeometry) => geometry.rotateX(-Math.PI / 2)

  // The slab: thick terrazzo with rounded corners and a soft edge, floating on the page.
  put(world.scene, world.mesh(lying(rounded(4.2, 3.0, 0.36), 0.24, 0.03, 14), terrazzo), 0, -0.24, 0)

  // Print: the portrait in three layers, then the wordmark and the labels in foil and the swatch strokes.
  const FACE = 512
  // The portrait is cropped close. Every layer is drawn through the same zoom about the face.
  const crop = (g: CanvasRenderingContext2D, w: number, h: number) => {
    g.translate(w * 0.5, h * 0.36)
    g.scale(1.3, 1.3)
    g.translate(-w * 0.5, -h * 0.36)
  }
  const backPrint = atlas.draw(FACE, FACE, (g, w, h) => {
    const wall = g.createLinearGradient(0, 0, 0, h)
    wall.addColorStop(0, '#f4ddd3')
    wall.addColorStop(1, '#e9bba9')
    g.fillStyle = wall
    g.fillRect(0, 0, w, h)
    const glow = g.createRadialGradient(w * 0.3, h * 0.22, 0, w * 0.3, h * 0.22, w * 0.75)
    glow.addColorStop(0, 'rgba(255, 249, 242, 0.75)')
    glow.addColorStop(1, 'rgba(255, 249, 242, 0)')
    g.fillStyle = glow
    g.fillRect(0, 0, w, h)
    crop(g, w, h)
    // Hair behind the head and over the shoulders.
    g.fillStyle = '#2a1a15'
    g.beginPath()
    g.ellipse(w * 0.5, h * 0.37, w * 0.25, h * 0.27, 0, 0, Math.PI * 2)
    g.fill()
    g.beginPath()
    g.moveTo(w * 0.255, h * 0.38)
    g.bezierCurveTo(w * 0.21, h * 0.62, w * 0.22, h * 0.78, w * 0.27, h * 0.9)
    g.lineTo(w * 0.73, h * 0.9)
    g.bezierCurveTo(w * 0.78, h * 0.78, w * 0.79, h * 0.62, w * 0.745, h * 0.38)
    g.closePath()
    g.fill()
  })
  const skinPrint = atlas.draw(FACE, FACE, (g, w, h) => {
    crop(g, w, h)
    g.fillStyle = '#fff'
    // Shoulders, neck, ears, and a face that narrows to the chin.
    g.beginPath()
    g.moveTo(w * 0.05, h)
    g.bezierCurveTo(w * 0.07, h * 0.82, w * 0.3, h * 0.79, w * 0.43, h * 0.73)
    g.lineTo(w * 0.57, h * 0.73)
    g.bezierCurveTo(w * 0.7, h * 0.79, w * 0.93, h * 0.82, w * 0.95, h)
    g.closePath()
    g.fill()
    g.fillRect(w * 0.43, h * 0.5, w * 0.14, h * 0.26)
    for (const side of [-1, 1]) {
      g.beginPath()
      g.ellipse(w * (0.5 + side * 0.168), h * 0.4, w * 0.022, h * 0.042, 0, 0, Math.PI * 2)
      g.fill()
    }
    g.beginPath()
    g.moveTo(w * 0.5, h * 0.14)
    g.bezierCurveTo(w * 0.71, h * 0.14, w * 0.7, h * 0.43, w * 0.62, h * 0.54)
    g.bezierCurveTo(w * 0.57, h * 0.61, w * 0.53, h * 0.625, w * 0.5, h * 0.625)
    g.bezierCurveTo(w * 0.47, h * 0.625, w * 0.43, h * 0.61, w * 0.38, h * 0.54)
    g.bezierCurveTo(w * 0.3, h * 0.43, w * 0.29, h * 0.14, w * 0.5, h * 0.14)
    g.fill()
  })
  const overPrint = atlas.draw(FACE, FACE, (g, w, h) => {
    crop(g, w, h)
    const soft = (x: number, y: number, r: number, color: string, squash = 1) => {
      g.save()
      g.translate(x, y)
      g.scale(1, squash)
      const fade = g.createRadialGradient(0, 0, 0, 0, 0, r)
      fade.addColorStop(0, color)
      fade.addColorStop(1, color.replace(/[\d.]+\)$/, '0)'))
      g.fillStyle = fade
      g.beginPath()
      g.arc(0, 0, r, 0, Math.PI * 2)
      g.fill()
      g.restore()
    }
    // Shade under the chin and down one side, a flush on the cheeks, and light on the brow and the cheekbone.
    soft(w * 0.5, h * 0.66, w * 0.13, 'rgba(60, 24, 14, 0.42)', 0.55)
    soft(w * 0.66, h * 0.4, w * 0.12, 'rgba(70, 28, 16, 0.2)', 1.7)
    soft(w * 0.5, h * 0.98, w * 0.5, 'rgba(60, 24, 14, 0.16)', 0.3)
    soft(w * 0.4, h * 0.455, w * 0.075, 'rgba(214, 84, 76, 0.2)')
    soft(w * 0.6, h * 0.455, w * 0.075, 'rgba(214, 84, 76, 0.2)')
    soft(w * 0.45, h * 0.25, w * 0.13, 'rgba(255, 255, 255, 0.2)', 0.7)
    soft(w * 0.39, h * 0.4, w * 0.06, 'rgba(255, 255, 255, 0.16)')
    soft(w * 0.5, h * 0.4, w * 0.03, 'rgba(255, 255, 255, 0.16)', 2.2)
    g.lineCap = 'round'
    g.lineJoin = 'round'
    for (const side of [-1, 1]) {
      const x = w * (0.5 + side * 0.092)
      // Brow, a closed eye with its lashes, and the nostril's shadow.
      g.strokeStyle = 'rgba(42, 24, 18, 0.82)'
      g.lineWidth = w * 0.013
      g.beginPath()
      g.moveTo(x - side * w * 0.045, h * 0.325)
      g.quadraticCurveTo(x + side * w * 0.01, h * 0.3, x + side * w * 0.055, h * 0.322)
      g.stroke()
      g.lineWidth = w * 0.009
      g.beginPath()
      g.moveTo(x - side * w * 0.04, h * 0.378)
      g.quadraticCurveTo(x + side * w * 0.005, h * 0.398, x + side * w * 0.045, h * 0.376)
      g.stroke()
      g.strokeStyle = 'rgba(70, 28, 16, 0.3)'
      g.lineWidth = w * 0.008
      g.beginPath()
      g.arc(w * 0.5 + side * w * 0.018, h * 0.478, w * 0.012, side > 0 ? -0.4 : Math.PI - 1.2, side > 0 ? 1.2 : Math.PI + 0.4)
      g.stroke()
    }
    // Lips.
    g.fillStyle = 'rgba(176, 66, 70, 0.72)'
    g.beginPath()
    g.moveTo(w * 0.447, h * 0.538)
    g.quadraticCurveTo(w * 0.478, h * 0.52, w * 0.5, h * 0.53)
    g.quadraticCurveTo(w * 0.522, h * 0.52, w * 0.553, h * 0.538)
    g.quadraticCurveTo(w * 0.5, h * 0.578, w * 0.447, h * 0.538)
    g.fill()
    g.strokeStyle = 'rgba(96, 30, 34, 0.5)'
    g.lineWidth = w * 0.005
    g.beginPath()
    g.moveTo(w * 0.452, h * 0.539)
    g.quadraticCurveTo(w * 0.5, h * 0.548, w * 0.548, h * 0.539)
    g.stroke()
    // Hair over the crown, parted to one side, and a strand down each cheek.
    g.fillStyle = '#2a1a15'
    g.beginPath()
    g.moveTo(w * 0.27, h * 0.46)
    g.bezierCurveTo(w * 0.22, h * 0.2, w * 0.36, h * 0.07, w * 0.52, h * 0.075)
    g.bezierCurveTo(w * 0.69, h * 0.08, w * 0.78, h * 0.22, w * 0.73, h * 0.46)
    g.bezierCurveTo(w * 0.72, h * 0.34, w * 0.68, h * 0.24, w * 0.57, h * 0.185)
    g.bezierCurveTo(w * 0.5, h * 0.24, w * 0.37, h * 0.27, w * 0.31, h * 0.3)
    g.bezierCurveTo(w * 0.295, h * 0.36, w * 0.285, h * 0.42, w * 0.27, h * 0.46)
    g.fill()
    g.strokeStyle = 'rgba(120, 78, 60, 0.5)'
    g.lineWidth = w * 0.006
    for (let k = 0; k < 5; k++) {
      g.beginPath()
      g.moveTo(w * (0.56 - k * 0.012), h * (0.11 + k * 0.004))
      g.bezierCurveTo(w * (0.45 - k * 0.02), h * (0.16 + k * 0.012), w * (0.36 - k * 0.012), h * (0.2 + k * 0.016), w * (0.3 - k * 0.004), h * (0.3 + k * 0.02))
      g.stroke()
    }
    // A cream top with a scooped neck.
    g.fillStyle = '#fbf5ec'
    g.beginPath()
    g.moveTo(0, h)
    g.lineTo(w * 0.16, h * 0.83)
    g.lineTo(w * 0.24, h * 0.82)
    g.bezierCurveTo(w * 0.3, h * 0.98, w * 0.7, h * 0.98, w * 0.76, h * 0.82)
    g.lineTo(w * 0.84, h * 0.83)
    g.lineTo(w, h)
    g.closePath()
    g.fill()
  })

  const wordmark = atlas.draw(560, 96, (g, w, h) => {
    g.fillStyle = '#fff'
    spaced(g, 'SORCEA', w / 2, h / 2 + 3, 60, 0.42, 500, FONT.display)
  })
  const plateLabel = (text: string) => atlas.draw(Math.round(text.length * 46 + 40), 72, (g, w, h) => {
    g.fillStyle = '#fff'
    spaced(g, text, w / 2, h / 2 + 2, 40, 0.34, 500, FONT.display)
  })
  const homeLabel = plateLabel('HOMEPAGE')
  const searchLabel = plateLabel('SEARCH')
  const glintPrint = atlas.draw(128, 128, (g, w, h) => {
    g.strokeStyle = '#fff'
    g.lineCap = 'round'
    for (let k = 0; k < 5; k++) {
      g.globalAlpha = 0.16 + k * 0.1
      g.lineWidth = w * (0.15 - k * 0.026)
      g.beginPath()
      g.arc(w / 2, h / 2, w * 0.33, Math.PI * 1.08, Math.PI * 1.5)
      g.stroke()
    }
    g.globalAlpha = 1
  })
  const freshPrint = atlas.draw(512, 160, (g, w, h) => paintSmear(g, w, h, 11))
  const oldPrints = [23, 37, 51].map((seed) => atlas.draw(256, 96, (g, w, h) => paintSmear(g, w, h, seed)))

  // The palette: a brass sole, a lacquered tray with a well per pan, and a foil wordmark on its front lip.
  const palette = stand(PALETTE)
  put(palette, world.mesh(lying(rounded(TRAY.w, TRAY.d, 0.1), TRAY.sole, 0.006, 12), brass), 0, 0, 0)
  const wells = rounded(TRAY.w, TRAY.d, 0.1)
  for (let pan = 0; pan < PANS; pan++) wells.holes.push(new THREE.Path().absarc(panX(pan), -panZ(pan), WELL, 0, Math.PI * 2, true))
  put(palette, world.mesh(lying(wells, TRAY.top - TRAY.sole, 0.008, 12), lacquer), 0, TRAY.sole, 0)
  put(palette, world.bare(world.mesh(flat(atlas.plane(wordmark, 0.62)), foil)), 0, TRAY.top + 0.0006, 0.43)

  // The pans: a brass tin and a cake of pressed powder in each well. A tin is deep enough to stay in its well
  // when it rises.
  const tins = world.instances(new THREE.CylinderGeometry(TIN.r, TIN.r, TIN.h, 40).translate(0, -TIN.h / 2, 0), brass, PANS)
  const cakes = world.instances(lathe([[0.108, 0], [0.108, 0.004], [0.104, 0.009], [0.09, 0.0112], [0, 0.0118]], 40), pressed, PANS)
  for (let pan = 0; pan < PANS; pan++) cakes.setColorAt(pan, tint.setRGB(...SHADES[pan].rgb))
  palette.add(tins, cakes)
  // The marker ring that lands on the best match.
  const ring = put(palette, world.mesh(flat(new THREE.TorusGeometry(0.126, 0.013, 14, 56)), brass), RING_REST.x, 0.013, RING_REST.z)

  // The swatch tile: glazed white ceramic, three dry strokes from earlier matches, and the fresh stroke.
  const tile = stand(TILE)
  put(tile, world.mesh(lying(rounded(0.9, 0.62, 0.06), 0.04, 0.012, 12), ceramic), 0, 0, 0)
  const strokes = [{ pan: 1, x: -0.24, z: -0.19, turn: 0.1 }, { pan: 9, x: 0.06, z: -0.2, turn: -0.06 }, { pan: 16, x: 0.31, z: -0.17, turn: 0.16 }].map((stroke, k) => {
    const quad = flat(atlas.plane(oldPrints[k], 0.25)).rotateY(stroke.turn).translate(stroke.x, 0.0404, stroke.z)
    const rgb = SHADES[stroke.pan].rgb
    quad.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: 4 }, () => rgb).flat(), 3))
    return quad
  })
  tile.add(world.bare(world.mesh(mergeGeometries(strokes), world.surface(swatch))))
  // The fresh stroke is a strip the scroll draws across the tile, its leading edge rounded.
  const SMEAR = { w: 0.6, h: 0.19, cols: 30, rows: 6, bulge: 0.05 }
  const smearGeometry = flat(atlas.fit(new THREE.PlaneGeometry(SMEAR.w, SMEAR.h, SMEAR.cols, SMEAR.rows), freshPrint))
  const smearPosition = smearGeometry.getAttribute('position') as THREE.BufferAttribute
  const smearUv = smearGeometry.getAttribute('uv') as THREE.BufferAttribute
  smearPosition.setUsage(THREE.DynamicDrawUsage)
  smearUv.setUsage(THREE.DynamicDrawUsage)
  const smearRest = Float32Array.from(smearPosition.array)
  const smearMaterial = world.studio.surface(swatch)
  const smear = put(tile, world.bare(world.mesh(smearGeometry, smearMaterial)), -0.02, 0.0406, 0.1)
  smear.rotation.y = 0.05
  smear.frustumCulled = false
  smear.renderOrder = 2
  let smearDrawn = -1
  const wipe = (reveal: number) => {
    if (Math.abs(reveal - smearDrawn) < 1e-4) return
    smearDrawn = reveal
    smear.visible = reveal > 0.001
    const front = -SMEAR.w / 2 + (SMEAR.w + SMEAR.bulge) * reveal
    for (let i = 0; i < smearPosition.count; i++) {
      const across = (2 * smearRest[i * 3 + 2]) / SMEAR.h
      const x = Math.min(smearRest[i * 3], Math.max(-SMEAR.w / 2, front - SMEAR.bulge * across * across))
      smearPosition.setX(i, x)
      smearUv.setX(i, lerp(freshPrint.u0, freshPrint.u1, x / SMEAR.w + 0.5))
    }
    smearPosition.needsUpdate = true
    smearUv.needsUpdate = true
  }

  // The photo card: an instant print whose portrait is a backdrop, the skin as one tinted layer, and the features.
  const card = stand(CARD)
  put(card, world.box(PHOTO.w, 0.012, PHOTO.d, paper, 0.004), 0, 0.006, 0)
  const photo = world.surface({ color: '#000000', map: atlas.texture, mapMode: 'print', roughness: 0.5, coat: 0.3, decal: true })
  const skinMaterial = world.studio.surface({ color: '#000000', map: atlas.texture, mapMode: 'decal', ink: '#ffffff', roughness: 0.5, coat: 0.3, decal: true })
  const layers: [Region, THREE.Material][] = [[backPrint, photo], [skinPrint, skinMaterial], [overPrint, photo]]
  layers.forEach(([region, material], k) => {
    const layer = put(card, world.bare(world.mesh(flat(atlas.plane(region, PHOTO.side)), material)), 0, 0.0124 + k * 0.0003, PHOTO.z)
    layer.renderOrder = 1 + k
  })

  // The loupe: a brass rim around a domed lens, a ferrule, and a lacquered handle. The disc under the lens is the
  // sampled tone.
  const loupe = new THREE.Group()
  world.scene.add(loupe)
  loupe.add(world.mesh(flat(new THREE.TorusGeometry(LOUPE.ring, LOUPE.tube, 14, 56)), brass))
  put(loupe, world.mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.1, 20).rotateZ(-Math.PI / 2), brass), LOUPE.ring + 0.06, 0, 0)
  put(loupe, world.mesh(lathe([[0, 0], [0.019, 0], [0.024, 0.012], [0.03, 0.2], [0.032, 0.3], [0.028, 0.335], [0.017, 0.352], [0, 0.356]], 24).rotateZ(-Math.PI / 2), coral), LOUPE.ring + 0.105, 0, 0)
  const lensRadius = LOUPE.ring - LOUPE.tube * 0.6
  const lensAngle = Math.asin(lensRadius / 0.24)
  const lens = put(loupe, world.bare(world.mesh(new THREE.SphereGeometry(0.24, 40, 10, 0, Math.PI * 2, 0, lensAngle).translate(0, -0.24 * Math.cos(lensAngle), 0), world.surface({ color: '#eef4f2', opacity: 0.07, roughness: 0.03, coat: 1, shadow: 0 }))), 0, 0.002, 0)
  lens.renderOrder = 8
  put(loupe, world.bare(world.mesh(flat(atlas.plane(glintPrint, lensRadius * 2)), world.surface({ color: '#000000', map: atlas.texture, mapMode: 'decal', ink: '#ffffff', style: 'flat', opacity: 0.6, decal: true }))), 0, 0.03, 0).renderOrder = 9
  const sampleMaterial = world.studio.surface({ color: '#ffffff', roughness: 0.75, shadow: 0.5 })
  const sample = put(loupe, world.bare(world.mesh(flat(new THREE.CircleGeometry(lensRadius, 48)), sampleMaterial)), 0, -0.012, 0)
  const turned = (group: THREE.Group, x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyAxisAngle(new THREE.Vector3(0, 1, 0), group.rotation.y).add(group.position)
  const loupeY = 0.012 + LOUPE.tube + 0.003
  const loupeRest = turned(card, LOUPE.restX, LOUPE.tube + 0.002, LOUPE.restZ)
  const loupeSample = turned(card, SAMPLE.x, loupeY, SAMPLE.z)

  // The phone: an anodised body, a dark face, a blank page, four screens stacked behind a mask with rounded
  // corners, and a glass.
  const easel = stand(PHONE)
  const phone = put(easel, new THREE.Group(), 0, 0.004, 0)
  phone.rotation.x = -PHONE.lean
  const face = rounded(BODY.w - 0.03, BODY.h - 0.03, 0.098)
  const mask = rounded(BODY.w - 0.03, BODY.h - 0.03, 0.098)
  mask.holes.push(trace(new THREE.Path(), SCREEN.w - 0.012, SCREEN.h - 0.012, 0.07))
  const dark = world.surface({ color: '#0d0c0e', roughness: 0.12, coat: 1 })
  const anodised = world.surface({ color: '#e7c9b9', roughness: 0.38, metalness: 0.7 })
  put(phone, world.mesh(extrude(rounded(BODY.w, BODY.h, 0.11), BODY.t, 0.014, 12), anodised), 0, BODY.h / 2, 0)
  put(phone, world.bare(world.mesh(new THREE.ShapeGeometry(face, 12), dark)), 0, BODY.h / 2, BODY.t + 0.0006)
  put(phone, world.bare(world.mesh(new THREE.PlaneGeometry(SCREEN.w, SCREEN.h), world.surface({ color: '#14120f', emissive: '#e6e0d8', glow: 0.62, roughness: 1, shadow: 0 }))), 0, BODY.h / 2, BODY.t + 0.001)
  put(phone, world.bare(world.mesh(new THREE.ShapeGeometry(mask, 12), dark)), 0, BODY.h / 2, BODY.t + 0.0056)
  put(phone, world.bare(world.mesh(new THREE.ShapeGeometry(face, 12), world.surface({ color: '#ffffff', opacity: 0.02, roughness: 0.03, coat: 1, shadow: 0 }))), 0, BODY.h / 2, BODY.t + 0.0062).renderOrder = 6
  for (const [y, length] of [[1.1, 0.19], [0.86, 0.11]]) put(phone, world.box(0.012, length, 0.022, anodised, 0.005), BODY.w / 2 + 0.002, y, BODY.t / 2)
  // Every screen hangs from its top right corner. The homepage fills down from the top as it loads, and each
  // later screen pushes in from the right as a page does.
  const shots = SCREENS.map((src) => ctx.load(src))
  const screens = shots.map((shot, k) => {
    const material = world.studio.surface({ color: '#000000', roughness: 1, map: shot.texture, mapMode: 'screen', shadow: 0 })
    const mesh = put(phone, world.bare(world.mesh(new THREE.PlaneGeometry(SCREEN.w, SCREEN.h).translate(-SCREEN.w / 2, -SCREEN.h / 2, 0), material)), SCREEN.w / 2, (BODY.h + SCREEN.h) / 2, BODY.t + 0.0016 + k * 0.0008)
    return { mesh, material }
  })
  // The easel: a plaster wedge the phone leans on, and a brass bar that stops its foot.
  const WEDGE = { h: 0.9, w: 0.5 }
  const run = WEDGE.h * Math.tan(PHONE.lean)
  const profile = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(0.6, 0), new THREE.Vector2(run + 0.08, WEDGE.h), new THREE.Vector2(run, WEDGE.h)])
  put(easel, world.mesh(extrude(profile, WEDGE.w, 0.016, 4).rotateY(Math.PI / 2).translate(-WEDGE.w / 2, 0, 0), plaster), 0, 0, -0.002)
  put(easel, world.box(0.56, 0.04, 0.036, brass, 0.012), 0, 0.02, BODY.t + 0.034)

  // The rack: four glass tubes through a brass plate on a plaster foot. Their serum rises together.
  const rack = stand(RACK)
  put(rack, world.box(0.78, TUBE.foot, 0.26, plaster, 0.014), 0, TUBE.foot / 2, 0)
  put(rack, world.bare(world.mesh(atlas.plane(homeLabel, 0.4), foil)), 0, TUBE.foot / 2, 0.1308)
  const tubeX = (k: number) => (k - (TUBES - 1) / 2) * TUBE.pitch
  const plate = rounded(0.76, 0.2, 0.05)
  for (let k = 0; k < TUBES; k++) plate.holes.push(new THREE.Path().absarc(tubeX(k), 0, TUBE.r + 0.006, 0, Math.PI * 2, true))
  put(rack, world.mesh(lying(plate, 0.014, 0.004, 12), brass), 0, 0.37, 0)
  for (const side of [-1, 1]) put(rack, world.cylinder(0.011, 0.011, 0.29, brass, 16), side * 0.345, TUBE.foot + 0.145, 0)
  const bowl: [number, number][] = Array.from({ length: 9 }, (_, i) => [Math.sin((i / 8) * Math.PI / 2) * TUBE.r, TUBE.r - Math.cos((i / 8) * Math.PI / 2) * TUBE.r])
  const tubes = world.instances(lathe([...bowl, [TUBE.r, 0.49], [TUBE.r + 0.006, 0.502]], 28), glass, TUBES)
  const liquid = world.surface({ color: '#ffffff', opacity: 0.88, roughness: 0.08, coat: 1, shadow: 0.3 })
  const drops = world.instances(new THREE.SphereGeometry(TUBE.r - 0.008, 24, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), liquid, TUBES)
  const columns = world.instances(new THREE.CylinderGeometry(TUBE.r - 0.008, TUBE.r - 0.008, 1, 24).translate(0, 0.5, 0), liquid, TUBES)
  const SERUMS = ['#f0a79a', '#f3b877', '#e2a052', '#ec9482']
  for (let k = 0; k < TUBES; k++) {
    seat(tubes, k, tubeX(k), TUBE.foot, 0)
    seat(drops, k, tubeX(k), TUBE.foot + TUBE.r, 0)
    tint.setRGB(...linear(SERUMS[k]))
    drops.setColorAt(k, tint)
    columns.setColorAt(k, tint)
  }
  drops.renderOrder = 3
  columns.renderOrder = 3
  tubes.renderOrder = 4
  rack.add(drops, columns, world.bare(tubes))

  // The rail: seven glass beads on a brass rod, one per keystroke. A bead that is sent as a request glows.
  const rail = stand(RAIL)
  put(rail, world.box(1.12, 0.07, 0.2, plaster, 0.014), 0, 0.035, 0)
  put(rail, world.bare(world.mesh(atlas.plane(searchLabel, 0.26), foil)), 0, 0.035, 0.1008)
  for (const side of [-1, 1]) {
    put(rail, world.cylinder(0.014, 0.016, 0.1, brass, 16), side * (BEAD.reach + 0.03), 0.12, 0)
    put(rail, world.mesh(new THREE.SphereGeometry(0.023, 16, 12), brass), side * (BEAD.reach + 0.03), 0.175, 0)
  }
  put(rail, world.mesh(new THREE.CylinderGeometry(0.007, 0.007, BEAD.reach * 2 + 0.06, 10).rotateZ(Math.PI / 2), brass), 0, BEAD.y, 0)
  const beads = world.instances(new THREE.SphereGeometry(BEAD.r, 28, 18), world.surface({ color: '#efb09d', opacity: 0.6, roughness: 0.05, coat: 1, shadow: 0 }), BEADS)
  const embers = world.instances(new THREE.SphereGeometry(BEAD.r * 0.7, 20, 12), world.surface({ color: '#ffb27a', roughness: 0.3, emissive: '#ff8f4d', glow: 1.7, shadow: 0 }), BEADS)
  beads.renderOrder = 4
  rail.add(world.bare(embers), world.bare(beads))

  // The dropper bottle: clear glass, apricot serum, a glass pipette, a brass collar, and a rubber bulb.
  const bottle = stand(BOTTLE)
  const serum = put(bottle, world.mesh(lathe([[0, 0.04], [0.15, 0.04], [0.178, 0.058], [0.183, 0.09], [0.183, 0.37], [0, 0.37]]), world.surface({ color: '#eda66c', opacity: 0.84, roughness: 0.08, coat: 1, shadow: 0.3 })), 0, 0, 0)
  serum.renderOrder = 3
  const pipette = put(bottle, world.bare(world.mesh(new THREE.CylinderGeometry(0.02, 0.013, 0.6, 14), world.surface({ color: '#ffffff', opacity: 0.22, roughness: 0.05, coat: 1, shadow: 0 }))), 0, 0.39, 0)
  pipette.renderOrder = 4
  const flask = put(bottle, world.bare(world.mesh(lathe([[0, 0], [0.15, 0], [0.185, 0.008], [0.2, 0.03], [0.2, 0.4], [0.195, 0.45], [0.17, 0.5], [0.12, 0.545], [0.092, 0.57], [0.086, 0.6], [0.086, 0.69]]), glass)), 0, 0, 0)
  flask.renderOrder = 5
  put(bottle, world.mesh(lathe([[0.088, 0.655], [0.106, 0.66], [0.11, 0.675], [0.11, 0.76], [0.102, 0.776], [0.06, 0.78]], 32), brass), 0, 0, 0)
  put(bottle, world.mesh(lathe([[0.06, 0.778], [0.072, 0.8], [0.079, 0.86], [0.072, 0.95], [0.052, 1.0], [0.026, 1.026], [0, 1.032]], 32), rubber), 0, 0, 0)
  const label = put(bottle, world.bare(world.mesh(atlas.fit(new THREE.CylinderGeometry(0.2012, 0.2012, 0.045, 24, 1, true, 0.5 - 0.66, 1.32), wordmark), foil)), 0, 0.25, 0)
  label.renderOrder = 6

  // The cream jar: frosted glass, the cream with its swirl, and the lacquered lid beside it.
  const jar = stand(JAR)
  put(jar, world.cylinder(0.222, 0.222, 0.215, cream, 40), 0, 0.03 + 0.1075, 0)
  put(jar, world.mesh(swirl(0.222, 0.075), cream), 0, 0.245, 0).rotation.y = 0.8
  put(jar, world.bare(world.mesh(lathe([[0, 0], [0.26, 0], [0.292, 0.012], [0.3, 0.04], [0.3, 0.19], [0.288, 0.214], [0.256, 0.226], [0.256, 0.298], [0.249, 0.31], [0.232, 0.31], [0.225, 0.3], [0.225, 0.2]], 56), frosted)), 0, 0, 0).renderOrder = 5
  const lid = stand(LID)
  put(lid, world.mesh(lathe([[0, 0], [0.266, 0], [0.275, 0.01], [0.275, 0.09], [0.268, 0.104], [0.25, 0.11], [0, 0.11]], 56), coral), 0, 0, 0)
  put(lid, world.mesh(flat(new THREE.TorusGeometry(0.262, 0.006, 8, 56)), brass), 0, 0.108, 0)
  put(lid, world.bare(world.mesh(flat(atlas.plane(wordmark, 0.34)), world.surface({ color: '#000000', map: atlas.texture, mapMode: 'decal', ink: '#f6e3c4', roughness: 0.35, metalness: 0.4, decal: true }))), 0, 0.1106, 0)

  // A brass spatula with a dab of cream on its blade, left where it was put down.
  const spatula = stand(SPATULA)
  put(spatula, world.mesh(lathe([[0, 0], [0.011, 0.004], [0.013, 0.2], [0.009, 0.4], [0.006, 0.43]], 14).rotateZ(-Math.PI / 2), brass), -0.3, 0.014, 0)
  put(spatula, world.box(0.17, 0.007, 0.06, brass, 0.003), 0.2, 0.008, 0)
  put(spatula, world.mesh(new THREE.SphereGeometry(0.03, 20, 12).scale(1.5, 0.5, 1), cream), 0.21, 0.02, 0)

  // The match: every pan's Delta-E to the tone, its rank, and the ring's goal. A choice eases toward a new match.
  const distances = new Float32Array(PANS)
  const ranked = Array.from({ length: PANS }, (_, i) => i)
  const goalLift = new Float32Array(PANS)
  const goalOrder = new Float32Array(PANS)
  const lift = new Float32Array(PANS)
  const order = new Float32Array(PANS)
  const raised = new Float32Array(PANS).fill(-1)
  const skinGoal: Triple = [0, 0, 0]
  const skin: Triple = [0, 0, 0]
  const shade: Triple = [0, 0, 0]
  const ringAt = { x: 0, z: 0 }
  let best = 0
  const match = (hex: string) => {
    const rgb = linear(hex)
    const lab = linearToLab(rgb)
    for (let pan = 0; pan < PANS; pan++) distances[pan] = deltaE(SHADES[pan].lab, lab)
    ranked.sort((p, q) => distances[p] - distances[q])
    ranked.forEach((pan, rank) => {
      goalOrder[pan] = rank
      goalLift[pan] = LIFTS[rank] ?? 0
    })
    best = ranked[0]
    skinGoal[0] = rgb[0]
    skinGoal[1] = rgb[1]
    skinGoal[2] = rgb[2]
  }
  match(DEFAULT_TONE)
  lift.set(goalLift)
  order.set(goalOrder)
  for (let k = 0; k < 3; k++) {
    skin[k] = skinGoal[k]
    shade[k] = SHADES[best].rgb[k]
  }
  ringAt.x = panX(best)
  ringAt.z = panZ(best)

  let dt = 0
  let settling = false
  const ease = (from: number, to: number) => {
    const value = approach(from, to, dt, 0.15)
    if (value !== to) settling = true
    return value
  }
  const anchorLoupe = new THREE.Vector3()
  const anchorMatch = new THREE.Vector3()
  const anchorLoad = turned(rack, 0, 0.62, 0)
  const anchorSearch = turned(rail, 0.3, 0.21, 0)
  let filled = -1
  let typed = -1

  return world.finish((state) => {
    const { frame } = state
    const journey = frame.mode === 'journey'
    const work = journey ? state.act('work') : 1
    const impact = journey ? state.act('impact') : 1
    dt = frame.dt
    settling = false

    // The loupe lifts off the slab, crosses to the portrait, and settles on the cheek. The sample fills its lens.
    const travel = glide(work, 0.1, 0.3)
    loupe.position.lerpVectors(loupeRest, loupeSample, travel)
    loupe.rotation.y = lerp(LOUPE.restTurn, LOUPE.turn, travel)
    loupe.position.y += 0.14 * 4 * travel * (1 - travel)
    const taken = glide(work, 0.31, 0.41)
    sample.visible = taken > 0.01
    sample.scale.setScalar(Math.max(taken, 0.01))
    for (let k = 0; k < 3; k++) {
      skin[k] = ease(skin[k], skinGoal[k])
      shade[k] = ease(shade[k], SHADES[best].rgb[k])
    }
    skinMaterial.uniforms.uInk.value.set(skin[0], skin[1], skin[2])
    sampleMaterial.uniforms.uBase.value.set(skin[0], skin[1], skin[2])
    smearMaterial.uniforms.uInk.value.set(shade[0], shade[1], shade[2])

    // The palette: the five closest pans rise, best match first and highest.
    let top = 0
    for (let pan = 0; pan < PANS; pan++) {
      lift[pan] = ease(lift[pan], goalLift[pan])
      order[pan] = ease(order[pan], goalOrder[pan])
      const height = lift[pan] * glide(work, 0.46 + order[pan] * 0.03, 0.57 + order[pan] * 0.03)
      top = Math.max(top, height)
      if (Math.abs(height - raised[pan]) < 1e-5) continue
      raised[pan] = height
      seat(tins, pan, panX(pan), TIN.top + height, panZ(pan))
      seat(cakes, pan, panX(pan), TIN.top + height, panZ(pan))
    }

    // The ring arcs from the slab onto the best match, and slides to a new one after a choice.
    ringAt.x = ease(ringAt.x, panX(best))
    ringAt.z = ease(ringAt.z, panZ(best))
    const landed = glide(work, 0.62, 0.78)
    ring.position.set(
      lerp(RING_REST.x, ringAt.x, landed),
      lerp(0.013, TIN.top + top + 0.014, landed) + 0.2 * 4 * landed * (1 - landed),
      lerp(RING_REST.z, ringAt.z, landed),
    )

    // The stroke of the matched shade is drawn across the tile.
    wipe(glide(work, 0.78, 0.9))

    // The homepage's requests: the four tubes fill together, and the page fills the screen as they do. The page
    // clears as the work act ends, so the last act opens on a blank screen.
    const fill = journey ? glide(impact, 0.1, 0.32) : 1
    if (fill !== filled) {
      filled = fill
      for (let k = 0; k < TUBES; k++) seat(columns, k, tubeX(k), TUBE.foot + TUBE.r, 0, 1, Math.max(0.002, fill * TUBE.column), 1)
    }
    const loaded = journey ? 1 - glide(work, 0.94, 1) + fill : 1

    // The phone then steps through its screens: search before the typing, then the score and the comparison. A
    // screen the next one covers is not drawn.
    const pushed = journey ? impact : 0
    // A screenshot that failed to load leaves its screen dark, and the journey goes on without it.
    let ready = shots[0].ready || shots[0].failed
    let covered = 0
    for (let k = screens.length - 1; k >= 0; k--) {
      const shown = k === 0 ? loaded : glide(pushed, PUSHES[k], PUSHES[k] + PUSH_SPAN)
      const screen = screens[k]
      screen.mesh.visible = shown > 0.001 && covered < 1
      covered = Math.max(covered, shown)
      if (k === 0) {
        screen.mesh.scale.y = Math.max(shown, 0.001)
        screen.material.uniforms.uMapST.value.set(1, shown, 0, 1 - shown)
      } else {
        screen.mesh.scale.x = Math.max(shown, 0.001)
        screen.material.uniforms.uMapST.value.set(shown, 1, 0, 0)
        if (pushed > 0 && !shots[k].ready && !shots[k].failed) ready = false
      }
    }
    state.ready = ready

    // Search: each keystroke slides one bead to the right. Only a bead that ends a pause is sent, and glows.
    if (impact !== typed) {
      typed = impact
      for (let key = 0; key < BEADS; key++) {
        const bead = BEADS - 1 - key
        const slid = glide(impact, KEYS[key], KEYS[key] + KEY_SPAN)
        const x = lerp(-BEAD.reach + BEAD.r + bead * BEAD.pitch, BEAD.reach - BEAD.r - key * BEAD.pitch, slid)
        let glow = 0
        for (let k = 0; k < SENT.length; k++) if (SENT[k][0] === key) glow = glide(impact, SENT[k][1], SENT[k][1] + 0.035)
        seat(beads, bead, x, BEAD.y, 0)
        seat(embers, bead, x, BEAD.y, 0, glow, glow, glow)
        beads.setColorAt(bead, tint.setRGB(1, lerp(1, 0.72, glow), lerp(1, 0.45, glow)))
      }
      if (beads.instanceColor) beads.instanceColor.needsUpdate = true
    }

    anchorLoupe.copy(loupe.position).y += 0.06
    anchorMatch.set(ring.position.x, ring.position.y + 0.02, ring.position.z).applyAxisAngle(THREE.Object3D.DEFAULT_UP, palette.rotation.y).add(palette.position)
    world.anchors.set('loupe', anchorLoupe)
    world.anchors.set('match', anchorMatch)
    world.anchors.set('load', anchorLoad)
    world.anchors.set('search', anchorSearch)
    if (settling) state.busy = true
  }, {
    command(name, value) {
      if (name === 'tone' && /^#[0-9a-f]{6}$/i.test(value)) match(value)
    },
  })
}

export default scene
