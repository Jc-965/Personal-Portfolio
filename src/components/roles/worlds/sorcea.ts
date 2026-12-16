/**
 * The Sorcea world: the app as a cosmetics still life. On a terrazzo slab sit a pressed-powder palette whose
 * eighteen pans are a CIELAB ramp of foundation shades, a ceramic swatch tile, a photo card under a brass loupe, a
 * phone open on the app's search screen, a rack of glass tubes, a rail of glass beads whose base carries two
 * counters, a dropper bottle of serum, and an open jar of cream.
 *
 * In a row the still life rests with the default skin tone matched and the search field empty. On the journey page
 * the arrival shows the whole slab before the match. The work act carries the loupe onto the portrait, where it
 * samples the skin tone. The palette answers: the pans closest to the tone by Delta-E rise in rank order, a brass
 * ring lands on the best match, and a smear of that shade is drawn across the tile.
 *
 * The last act opens on the rack, whose four tubes fill together as the homepage's requests run side by side. It
 * then moves to the phone and the rail, where the chosen word types into the search field one letter per bead.
 * Typing pauses at fixed points in the word, and only the bead that ends a pause is sent: it glows, a pulse of
 * light carries the request to the phone, and the result rows refresh when it lands. The rail's counters roll up
 * the keystrokes and the requests. Every motion follows the scroll, except the short eases after the visitor
 * chooses another skin tone or another word.
 */
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { approach, clamp01, glide, lerp, linear, mulberry32, smoother } from '../worldkit/math'
import { extrude, lathe, lying, rounded, trace } from '../worldkit/shape'
import { FONT, fillSpaced, type Region } from '../worldkit/text'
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
const RAIL = { x: -1.17, z: -0.36, turn: 0.24 }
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

/** The phone: its body, and a screen in a tall phone's proportions. */
const SCREEN = { w: 0.74, h: (0.74 * 1080) / 527 }
const BODY = { w: 0.8, h: (0.74 * 1080) / 527 + 0.072, t: 0.07 }
/**
 * The screen's print in canvas pixels, and where the search screen's parts sit on it in the same pixels: the
 * wordmark's centre line, the search field, the typed text's left edge, the result rows (their top, pitch, swatch
 * size, the bars' left edge, and the longest each of the two bars can be), and the top of the tab bar.
 */
const PRINT = { w: 420, h: Math.round((420 * 1080) / 527) }
const VIEW = {
  mark: 58,
  field: { x: 22, y: 94, w: 376, h: 84 },
  text: 74,
  rows: { y: 204, pitch: 114, swatch: 72, bar: 112, title: 262, sub: 172 },
  tabs: 800,
}
/** World units per pixel of the screen's print. */
const PX = SCREEN.w / PRINT.w
/** A typed word's print: a cell per letter and the font size in canvas pixels, and the scale it is set at on the screen. */
const GLYPH = { w: 40, h: 80, size: 64, scale: 0.6 }
/** The placeholder's print width in canvas pixels. */
const HINT = 440
/** The result rows, the colours their swatches take, and the skeleton they show before any request has landed. */
const RESULTS = 5
const SWATCHES = ['#f0a79a', '#f3b877', '#e2a052', '#ec9482', '#d98a70', '#c98f6b', '#f6d7a8', '#b5735a', '#efb09d', '#e7c9b9']
const SKELETON = { color: '#ebe2dc', title: 0.82, sub: 0.52 }
/** The photo card and the loupe: the card's size, the photo on it, and the point the loupe samples. */
const PHOTO = { w: 0.74, d: 0.9, side: 0.64, z: -0.08 }
const SAMPLE = { x: -0.075, z: -0.095 }
/** The loupe's rim, where it lies beside the card, and how its handle is turned there and on the portrait. */
const LOUPE = { ring: 0.125, tube: 0.018, restX: 0.56, restZ: -0.12, restTurn: -1.25, turn: -1.85 }

/** The rack's tubes and the rail's beads. */
const TUBES = 4
const TUBE = { pitch: 0.155, r: 0.05, foot: 0.09, column: 0.34 }
/** The rail: a plaster base, and eleven glass beads, one for each letter of the longest word. */
const BASE = { w: 1.6, h: 0.11, d: 0.22 }
const BEADS = 11
const BEAD = { r: 0.05, pitch: 0.1, reach: 0.71, y: 0.185 }
/** The counters' digit strip in canvas pixels (0 to 9, then 0 again so 9 can roll over), and its world units per pixel. */
const DIGIT = { w: 46, h: 76, cells: 11, scale: 0.00112 }
/** World units per canvas pixel of the rail's foil labels. */
const LETTERING = 0.00085

/** The words the visitor can search for, and the number of letters typed at each pause that sends a request. */
const QUERIES: Record<string, readonly number[]> = { serum: [5], sunscreen: [3, 9], cleanser: [5, 8], moisturizer: [3, 7, 11] }
/** The word typed before the visitor chooses one. */
const DEFAULT_QUERY = 'serum'
/**
 * Typing on the last act's clock: where it starts and ends, a pause's length in keystrokes, and the share of a
 * keystroke's slot its bead takes to slide. Within a pause the request is sent a quarter of the way in, and its
 * pulse lands at seven tenths.
 */
const TYPING = { from: 0.27, to: 0.9, pause: 2.6, slide: 0.7, send: 0.25, land: 0.7 }
/** In keystroke slots: how long a sent bead takes to light, and how each result row lags the one above and refills. */
const GLOW = 0.3
const ROW_LAG = 0.08
const ROW_SPAN = 0.32
/** The pulse's tail: its strokes, and the share of the flight each covers. */
const TAIL = 8
const TAIL_STEP = 0.05
/** Seconds the field takes to clear after a choice, and to retype the new word up to the scroll's position. */
const ERASE = 0.3
const RETYPE = 0.9

/** One page of results: per row, a swatch colour and the lengths of its two bars as shares of their longest. */
interface Page {
  rgb: Triple[]
  title: number[]
  sub: number[]
}

/** When one word's keystrokes, requests, and landings happen on the last act's clock, and the pages its requests return. */
interface Plan {
  word: string
  keys: number[]
  /** The keystroke that ends each pause, when its request is sent, and when its pulse lands. */
  sent: number[]
  sends: number[]
  lands: number[]
  /** The act's progress one keystroke slot takes. */
  step: number
  pages: Page[]
}

/** Lays out a word's typing on the last act's clock. Its result pages come from `seed`, so they are the same on every visit. */
function plan(word: string, seed: number): Plan {
  const pauses = QUERIES[word]
  const step = (TYPING.to - TYPING.from) / (word.length + pauses.length * TYPING.pause)
  const keys: number[] = []
  const sends: number[] = []
  const lands: number[] = []
  let t = TYPING.from
  for (let key = 0; key < word.length; key++) {
    keys.push(t)
    t += step
    if (!pauses.includes(key + 1)) continue
    sends.push(t + TYPING.send * TYPING.pause * step)
    lands.push(t + TYPING.land * TYPING.pause * step)
    t += TYPING.pause * step
  }
  // Each page gives every row a swatch colour unlike the one it replaces, so a refresh always shows.
  const random = mulberry32(seed)
  let picks = Array.from({ length: RESULTS }, () => -1)
  const pages = pauses.map(() => {
    picks = picks.map((last) => (last < 0 ? Math.floor(random() * SWATCHES.length) : (last + 1 + Math.floor(random() * (SWATCHES.length - 1))) % SWATCHES.length))
    return {
      rgb: picks.map((pick) => linear(SWATCHES[pick])),
      title: picks.map(() => 0.42 + random() * 0.58),
      sub: picks.map(() => 0.3 + random() * 0.62),
    }
  })
  return { word, keys, sent: pauses.map((typed) => typed - 1), sends, lands, step, pages }
}

const HOME: Shot = { at: [0, 0.34, 0], span: [5.1, 3.5], yaw: 0.5, pitch: 0.5 }
const KNOTS = [
  { t: 0, shot: HOME },
  { t: 0.62, shot: { at: [-0.05, 0.28, 0.1], span: [4.3, 2.9], yaw: 0.24, pitch: 0.4 } },
  { t: 1.1, shot: { at: [CARD.x + 0.2, 0.03, CARD.z], span: [1.75, 1.2], yaw: 0.3, pitch: 0.9, pool: 1.3 } },
  { t: 1.4, shot: { at: [CARD.x + 0.02, 0.03, CARD.z - 0.05], span: [1.4, 1.0], yaw: 0.25, pitch: 0.94, pool: 1.3 } },
  { t: 1.6, shot: { at: [-0.28, 0.05, 0.4], span: [3.3, 1.75], yaw: -0.05, pitch: 0.68, pool: 2.1 } },
  { t: 1.92, shot: { at: [-0.3, 0.06, 0.38], span: [3.15, 1.66], yaw: -0.12, pitch: 0.62, pool: 2.1 } },
  // The last act: the rack while its tubes fill, then the phone's screen above the rail while the word types.
  { t: 2.08, shot: { at: [-0.34, 0.3, -1.0], span: [1.8, 1.3], yaw: 0.24, pitch: 0.36, pool: 1.2 } },
  { t: 2.2, shot: { at: [-0.36, 0.31, -1.0], span: [1.72, 1.25], yaw: 0.18, pitch: 0.34, pool: 1.2 } },
  { t: 2.32, shot: { at: [-1.12, 0.72, -0.62], span: [1.78, 1.8], yaw: 0.28, pitch: 0.3, pool: 1.5 } },
  { t: 2.62, shot: { at: [-1.1, 0.72, -0.64], span: [1.75, 1.76], yaw: 0.22, pitch: 0.28, pool: 1.5 } },
  { t: 2.96, shot: { at: [-1.1, 0.7, -0.62], span: [1.78, 1.8], yaw: 0.3, pitch: 0.31, pool: 1.5 } },
] as const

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
      keyFrom: [-0.85, 0.85, 0.52], key: '#fff3e5', keyPower: 1.23,
      sky: '#ffe8de', ground: '#ebc2ba', fillPower: 0.46,
      boxFrom: [0.4, 0.7, -0.6], box: '#ffe9df', boxPower: 2.4,
      room: 1.56, backdrop: '#000000', fog: [14, 40], ao: [0, 0.2, 0.3], poolDim: 0.5,
    },
    home: HOME,
    knots: KNOTS,
    atlas: [2048, 1224],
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

  const terrazzo = world.surface({ color: '#e1b9ac', tone: '#fbe3c9', third: '#ab635b', pattern: 'terrazzo', scale: 6, roughness: 0.48, coat: 0.18, bump: 0.12, shadow: 0.8 })
  const brass = world.surface({ color: '#e2a354', roughness: 0.24, metalness: 1 })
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

  // Print: the phone's screen and the counters' digits first, since the atlas packs its tallest regions best on its
  // first shelf. Then the portrait in three layers, the wordmark and the labels in foil, the swatch strokes, and the
  // typed words.
  const screenPrint = atlas.draw(PRINT.w, PRINT.h, (g, w) => {
    const lens = (x: number, y: number, r: number, color: string, width: number) => {
      g.strokeStyle = color
      g.lineWidth = width
      g.lineCap = 'round'
      g.beginPath()
      g.arc(x, y, r, 0, Math.PI * 2)
      g.moveTo(x + r * 0.72, y + r * 0.72)
      g.lineTo(x + r * 1.55, y + r * 1.55)
      g.stroke()
    }
    // The page in warm white, with the wordmark small at the top.
    g.fillStyle = '#fbf7f3'
    g.fillRect(0, 0, w, PRINT.h)
    g.fillStyle = '#b8705d'
    fillSpaced(g, 'SORCEA', w / 2, VIEW.mark, 25, { tracking: 0.5, family: FONT.display })
    // The search field: a pill with a magnifier at its left end.
    const { field } = VIEW
    g.beginPath()
    g.roundRect(field.x, field.y, field.w, field.h, field.h / 2)
    g.fillStyle = '#f3e9e3'
    g.fill()
    g.lineWidth = 2.5
    g.strokeStyle = '#e2c9bc'
    g.stroke()
    lens(field.x + 30, field.y + field.h / 2 - 3, 10, '#a3806f', 3.5)
    // Hairlines between the result rows.
    g.fillStyle = '#efe4dd'
    for (let row = 1; row < RESULTS; row++) g.fillRect(field.x, VIEW.rows.y + row * VIEW.rows.pitch - 1, field.w, 2)
    // The tab bar: home, search (lit, with a dot under it), scan, and profile.
    g.fillStyle = '#f6efea'
    g.fillRect(0, VIEW.tabs, w, PRINT.h - VIEW.tabs)
    g.fillStyle = '#eadcd3'
    g.fillRect(0, VIEW.tabs, w, 2)
    const tabY = VIEW.tabs + 28
    const tabX = (tab: number) => (w * (tab + 0.5)) / 4
    g.strokeStyle = '#bba89e'
    g.lineWidth = 3
    g.lineJoin = 'round'
    g.beginPath()
    g.moveTo(tabX(0) - 13, tabY - 1)
    g.lineTo(tabX(0), tabY - 13)
    g.lineTo(tabX(0) + 13, tabY - 1)
    g.moveTo(tabX(0) - 9, tabY - 4)
    g.lineTo(tabX(0) - 9, tabY + 11)
    g.lineTo(tabX(0) + 9, tabY + 11)
    g.lineTo(tabX(0) + 9, tabY - 4)
    g.stroke()
    lens(tabX(1) - 3, tabY - 3, 9.5, '#d27e66', 3.5)
    g.fillStyle = '#d27e66'
    g.beginPath()
    g.arc(tabX(1), tabY + 22, 3, 0, Math.PI * 2)
    g.fill()
    g.strokeStyle = '#bba89e'
    g.lineWidth = 3
    g.beginPath()
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      g.moveTo(tabX(2) + sx * 12, tabY + sy * 5)
      g.lineTo(tabX(2) + sx * 12, tabY + sy * 12)
      g.lineTo(tabX(2) + sx * 5, tabY + sy * 12)
    }
    g.moveTo(tabX(2) - 7, tabY)
    g.lineTo(tabX(2) + 7, tabY)
    g.stroke()
    g.beginPath()
    g.arc(tabX(3), tabY - 5, 6.5, 0, Math.PI * 2)
    g.moveTo(tabX(3) - 12, tabY + 13)
    g.quadraticCurveTo(tabX(3), tabY - 1, tabX(3) + 12, tabY + 13)
    g.stroke()
  })
  const digitStrip = atlas.draw(DIGIT.w, DIGIT.h * DIGIT.cells, (g, w) => {
    g.fillStyle = '#fff'
    g.font = `500 58px ${FONT.display}`
    g.textAlign = 'center'
    g.textBaseline = 'alphabetic'
    for (let cell = 0; cell < DIGIT.cells; cell++) g.fillText(String(cell % 10), w / 2, (cell + 0.5) * DIGIT.h + 21)
  })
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
    fillSpaced(g, 'SORCEA', w / 2, h / 2 + 3, 60, { tracking: 0.42, weight: 500, family: FONT.display })
  })
  const plateLabel = (text: string) => atlas.draw(Math.round(text.length * 46 + 40), 72, (g, w, h) => {
    g.fillStyle = '#fff'
    fillSpaced(g, text, w / 2, h / 2 + 2, 40, { tracking: 0.34, weight: 500, family: FONT.display })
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
  const keysLabel = plateLabel('KEYSTROKES')
  const requestsLabel = plateLabel('REQUESTS')
  // Each word is set in a monospaced face, one letter centred in each cell, so typing reveals it a cell at a time.
  const wordPrints = new Map(Object.keys(QUERIES).map((word) => [word, atlas.draw(word.length * GLYPH.w, GLYPH.h, (g, _w, h) => {
    g.fillStyle = '#fff'
    g.font = `500 ${GLYPH.size}px ${FONT.mono}`
    g.textAlign = 'center'
    g.textBaseline = 'alphabetic'
    Array.from(word).forEach((letter, i) => g.fillText(letter, (i + 0.5) * GLYPH.w, h * 0.68))
  })]))
  const hintPrint = atlas.draw(HINT, GLYPH.h, (g, _w, h) => {
    g.fillStyle = '#fff'
    g.font = `400 ${GLYPH.size * 0.82}px ${FONT.sans}`
    g.textAlign = 'left'
    g.textBaseline = 'alphabetic'
    g.fillText('Search products', 2, h * 0.68)
  })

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

  // The phone: an anodised body, a dark face, the search screen's print, a mask with rounded corners over the
  // print's edge, and a glass.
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
  const display = put(phone, new THREE.Group(), 0, BODY.h / 2, BODY.t + 0.001)
  display.add(world.bare(world.mesh(atlas.plane(screenPrint, SCREEN.w), world.surface({ color: '#000000', roughness: 1, map: atlas.texture, mapMode: 'screen', shadow: 0 }))))
  put(phone, world.bare(world.mesh(new THREE.ShapeGeometry(mask, 12), dark)), 0, BODY.h / 2, BODY.t + 0.0056)
  put(phone, world.bare(world.mesh(new THREE.ShapeGeometry(face, 12), world.surface({ color: '#ffffff', opacity: 0.02, roughness: 0.03, coat: 1, shadow: 0 }))), 0, BODY.h / 2, BODY.t + 0.0062).renderOrder = 6
  for (const [y, length] of [[1.1, 0.19], [0.86, 0.11]]) put(phone, world.box(0.012, length, 0.022, anodised, 0.005), BODY.w / 2 + 0.002, y, BODY.t / 2)

  // The search screen's moving parts, laid over its print in the screen's own coordinates (x right and y up from
  // its centre): the typed word, revealed a letter cell at a time, the placeholder it replaces, the caret, and the
  // result rows, whose swatches are instances and whose bars are strokes. All of them are unlit, like the print.
  const screenX = (px: number) => px * PX - SCREEN.w / 2
  const screenY = (py: number) => (PRINT.h / 2 - py) * PX
  const fieldY = screenY(VIEW.field.y + VIEW.field.h / 2)
  const cell = GLYPH.w * GLYPH.scale * PX
  const lineHeight = GLYPH.h * GLYPH.scale * PX
  const screenInk = (ink: string) => world.surface({ color: '#000000', map: atlas.texture, mapMode: 'decal', ink, style: 'flat', decal: true })
  const typedGeometry = new THREE.PlaneGeometry(1, 1).translate(0.5, 0, 0)
  const typedUv = typedGeometry.getAttribute('uv') as THREE.BufferAttribute
  typedUv.setUsage(THREE.DynamicDrawUsage)
  const typed = put(display, world.bare(world.mesh(typedGeometry, screenInk('#3d2b25'))), screenX(VIEW.text), fieldY, 0.0012)
  typed.scale.y = lineHeight
  const hintWidth = HINT * GLYPH.scale * PX
  const hint = put(display, world.bare(world.mesh(atlas.plane(hintPrint, hintWidth).translate(hintWidth / 2, 0, 0), screenInk('#b9a59a'))), screenX(VIEW.text), fieldY, 0.0012)
  const caret = put(display, world.bare(world.mesh(new THREE.PlaneGeometry(0.0072, lineHeight * 0.66), world.surface({ color: '#d27e66', style: 'flat', shadow: 0 }))), 0, fieldY + lineHeight * 0.03, 0.0012)
  const rowY = (row: number) => screenY(VIEW.rows.y + (row + 0.5) * VIEW.rows.pitch)
  const swatchSize = VIEW.rows.swatch * PX
  const swatches = world.instances(new THREE.ShapeGeometry(rounded(swatchSize, swatchSize, swatchSize * 0.24), 6), world.surface({ color: '#ffffff', style: 'flat', shadow: 0 }), RESULTS)
  display.add(world.bare(swatches))
  const swatchX = screenX(VIEW.field.x + VIEW.rows.swatch / 2)
  // Every row has four bars: the skeleton's two, and the two a page of results fills in.
  const BAR = { title: 15 * PX, sub: 11 * PX, left: screenX(VIEW.rows.bar), rise: 15 * PX, drop: 17 * PX }
  const bars = world.ink({ capacity: RESULTS * 4, color: '#ffffff', width: BAR.title, minPx: 0.6 })
  display.add(bars.mesh)
  const barA = new THREE.Vector3()
  const barB = new THREE.Vector3()
  for (let row = 0; row < RESULTS; row++) {
    for (const color of [SKELETON.color, '#5b443b']) {
      bars.line([barA, barB], { color })
      bars.line([barA, barB], { color: color === SKELETON.color ? color : '#cfbab0', width: BAR.sub / BAR.title })
    }
  }
  /** Draws bar `index` from the rows' left edge, `length` world units long including its round ends. */
  const setBar = (index: number, y: number, length: number, width: number) => {
    if (length < 1e-4) {
      bars.fade(index, 0)
      return
    }
    const left = BAR.left + width / 2
    barA.set(left, y, 0.0015)
    barB.set(Math.max(left, BAR.left + length - width / 2), y, 0.0015)
    bars.move(index, barA, barB)
    bars.fade(index, Math.min(1, length / width))
  }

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

  // The rail: eleven glass beads on a brass rod, one per keystroke, over a plaster base. A bead that is sent as a
  // request glows. Beads the chosen word does not need are hidden.
  const rail = stand(RAIL)
  put(rail, world.box(BASE.w, BASE.h, BASE.d, plaster, 0.014), 0, BASE.h / 2, 0)
  for (const side of [-1, 1]) {
    put(rail, world.cylinder(0.014, 0.016, 0.1, brass, 16), side * (BEAD.reach + 0.03), BASE.h + 0.05, 0)
    put(rail, world.mesh(new THREE.SphereGeometry(0.023, 16, 12), brass), side * (BEAD.reach + 0.03), BASE.h + 0.105, 0)
  }
  put(rail, world.mesh(new THREE.CylinderGeometry(0.007, 0.007, BEAD.reach * 2 + 0.06, 10).rotateZ(Math.PI / 2), brass), 0, BEAD.y, 0)
  const beads = world.instances(new THREE.SphereGeometry(BEAD.r, 28, 18), world.surface({ color: '#efb09d', opacity: 0.6, roughness: 0.05, coat: 1, shadow: 0 }), BEADS)
  const embers = world.instances(new THREE.SphereGeometry(BEAD.r * 0.7, 20, 12), world.surface({ color: '#ffb27a', roughness: 0.3, emissive: '#ff8f4d', glow: 1.7, shadow: 0 }), BEADS)
  beads.renderOrder = 4
  rail.add(world.bare(embers), world.bare(beads))
  /** Where a bead waits in the run at the right end of `strung` beads, and where it lands once its letter is typed. */
  const beadWaits = (bead: number, strung: number) => Math.min(BEAD.reach - BEAD.r, BEAD.reach - BEAD.r - (strung - 1 - bead) * BEAD.pitch)
  const beadTyped = (bead: number) => -BEAD.reach + BEAD.r + bead * BEAD.pitch

  // The base's face, in foil from left to right: SEARCH, then KEYSTROKES and REQUESTS, each with a two-digit counter.
  const faceY = BASE.h / 2
  const faceZ = BASE.d / 2 + 0.0008
  const digitW = DIGIT.w * DIGIT.scale
  const widths = [searchLabel.w * LETTERING, 0.07, keysLabel.w * LETTERING, 0.018, digitW * 2, 0.07, requestsLabel.w * LETTERING, 0.018, digitW * 2]
  const centres: number[] = []
  widths.reduce((left, width) => {
    centres.push(left + width / 2)
    return left + width
  }, -widths.reduce((sum, width) => sum + width, 0) / 2)
  const lettering = ([[searchLabel, 0], [keysLabel, 2], [requestsLabel, 6]] as const).map(([region, slot]) => atlas.plane(region, region.w * LETTERING).translate(centres[slot], faceY, faceZ))
  rail.add(world.bare(world.mesh(mergeGeometries(lettering), foil)))
  // The counters' four digits are one mesh. Each digit is a window onto the strip, and rolls as its window slides.
  const wheelX = [centres[4] - digitW / 2, centres[4] + digitW / 2, centres[8] - digitW / 2, centres[8] + digitW / 2]
  const wheelGeometry = mergeGeometries(wheelX.map((x) => new THREE.PlaneGeometry(digitW, DIGIT.h * DIGIT.scale).translate(x, faceY, faceZ)))
  const wheelUv = wheelGeometry.getAttribute('uv') as THREE.BufferAttribute
  wheelUv.setUsage(THREE.DynamicDrawUsage)
  rail.add(world.bare(world.mesh(wheelGeometry, foil)))
  const cellV = (digitStrip.v0 - digitStrip.v1) / DIGIT.cells
  /** Shows digit wheel `wheel` rolled to `offset` cells down the strip. Its corners run top left, top right, bottom left, bottom right. */
  const roll = (wheel: number, offset: number) => {
    const top = digitStrip.v1 + offset * cellV
    for (let corner = 0; corner < 4; corner++) wheelUv.setXY(wheel * 4 + corner, corner % 2 === 0 ? digitStrip.u0 : digitStrip.u1, corner < 2 ? top : top + cellV)
    wheelUv.needsUpdate = true
  }
  /** Shows `value` on the counter whose tens wheel is `wheel`, the tens rolling over as the ones pass from 9 to 0. */
  const tally = (wheel: number, value: number) => {
    const ones = value % 10
    roll(wheel, Math.floor(value / 10) + Math.max(0, ones - 9))
    roll(wheel + 1, ones)
  }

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

  // A brass spatula with a dab of cream on its blade.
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

  // Search: every word's plan, the word on the field and the one the visitor chose, how far the retype after a
  // choice has caught up with the scroll, and how many beads the rail shows, which eases to the word's length.
  const plans = new Map(Object.keys(QUERIES).map((word, k) => [word, plan(word, 17 + k * 101)]))
  let query = DEFAULT_QUERY
  let wanted = DEFAULT_QUERY
  let retype = 1
  let strung = DEFAULT_QUERY.length
  const skeleton = linear(SKELETON.color)
  // The pulse: a head and a tail of fading strokes on an arc from the sent bead to the phone. It lands just under
  // the search field, over the top of the result rows.
  const pulse = world.ink({ capacity: TAIL + 1, color: '#ff8a4c', width: 0.03, halo: 1.8, minPx: 1.5 })
  const pulseA = new THREE.Vector3()
  const pulseB = new THREE.Vector3()
  for (let m = 0; m < TAIL; m++) pulse.line([pulseA, pulseB], { width: 1 - (0.55 * m) / TAIL })
  pulse.dot(pulseA, { width: 1.9 })
  for (let m = 0; m <= TAIL; m++) pulse.fade(m, 0)
  world.scene.updateMatrixWorld(true)
  const landing = display.localToWorld(new THREE.Vector3(0, screenY(VIEW.rows.y - 10), 0.004))
  const launch = new THREE.Vector3()
  const bend = new THREE.Vector3()
  /** The point a share `t` of the way along the pulse's arc. */
  const along = (t: number, out: THREE.Vector3) => {
    const s = 1 - t
    return out.set(
      s * s * launch.x + 2 * s * t * bend.x + t * t * landing.x,
      s * s * launch.y + 2 * s * t * bend.y + t * t * landing.y,
      s * s * launch.z + 2 * s * t * bend.z + t * t * landing.z,
    )
  }

  /** Poses the rail, the counters, the pulse, and the screen for `words` at `clock` on the last act's clock. */
  const search = (words: Plan, clock: number, clearing: boolean) => {
    // Keystrokes: each bead slides from the waiting run on the right to the typed run on the left, so the beads read
    // in the word's order. A bead that ends a pause glows as its request is sent.
    const letters = words.word.length
    let keyed = 0
    let shown = 0
    for (let bead = 0; bead < BEADS; bead++) {
      const size = Math.max(1e-4, clamp01(strung - bead))
      const slid = bead < letters ? glide(clock, words.keys[bead], words.keys[bead] + TYPING.slide * words.step) : 0
      keyed += slid
      if (slid >= 0.5) shown++
      const request = words.sent.indexOf(bead)
      const glow = request < 0 ? 0 : glide(clock, words.sends[request], words.sends[request] + GLOW * words.step)
      const x = lerp(beadWaits(bead, strung), beadTyped(bead), slid)
      seat(beads, bead, x, BEAD.y, 0, size, size, size)
      seat(embers, bead, x, BEAD.y, 0, glow * size, glow * size, glow * size)
      beads.setColorAt(bead, tint.setRGB(1, lerp(1, 0.72, glow), lerp(1, 0.45, glow)))
    }
    if (beads.instanceColor) beads.instanceColor.needsUpdate = true
    let requested = 0
    for (let j = 0; j < words.sends.length; j++) requested += glide(clock, words.sends[j], words.sends[j] + GLOW * words.step)
    tally(0, keyed)
    tally(2, requested)

    // The field: the letters typed so far, the caret after them, and the placeholder while the field is empty.
    const print = wordPrints.get(words.word)!
    const right = print.u0 + ((print.u1 - print.u0) * shown) / letters
    typedUv.setXY(0, print.u0, print.v1)
    typedUv.setXY(1, right, print.v1)
    typedUv.setXY(2, print.u0, print.v0)
    typedUv.setXY(3, right, print.v0)
    typedUv.needsUpdate = true
    typed.scale.x = Math.max(shown, 1e-3) * cell
    typed.visible = shown > 0
    hint.visible = shown === 0
    caret.position.x = screenX(VIEW.text) + shown * cell + (shown > 0 ? 0.004 : -0.003)

    // The pulse flies while a request is between its bead and the phone, and its tail drains into the screen.
    let flying = -1
    let flight = 0
    for (let j = 0; j < words.sends.length; j++) {
      const u = (clock - words.sends[j]) / (words.lands[j] - words.sends[j])
      if (u > 0 && u < 1 + TAIL * TAIL_STEP) {
        flying = j
        flight = u
      }
    }
    if (flying < 0 || clearing) {
      for (let m = 0; m <= TAIL; m++) pulse.fade(m, 0)
    } else {
      rail.localToWorld(launch.set(beadTyped(words.sent[flying]), BEAD.y, 0))
      bend.addVectors(launch, landing).multiplyScalar(0.5).y += 0.55
      for (let m = 0; m < TAIL; m++) {
        const a = flight - m * TAIL_STEP
        const b = a - TAIL_STEP
        pulse.move(m, along(smoother(a), pulseA), along(smoother(b), pulseB))
        pulse.fade(m, a > 0 && b < 1 ? 1 - m / TAIL : 0)
      }
      pulse.move(TAIL, along(smoother(flight), pulseA), pulseA)
      pulse.fade(TAIL, flight < 1 ? 1 : 0)
    }

    // The result rows show the last page that landed, and the skeleton before any has. As a page lands, each row
    // empties and refills, the top row first.
    for (let row = 0; row < RESULTS; row++) {
      let from = -1
      let page = -1
      let refill = 1
      for (let j = 0; j < words.lands.length; j++) {
        const start = words.lands[j] + row * ROW_LAG * words.step
        if (clock < start) break
        from = j - 1
        page = j
        refill = glide(clock, start, start + ROW_SPAN * words.step)
      }
      const showing = refill < 0.5 ? from : page
      const size = refill < 0.5 ? 1 - smoother(refill * 2) : smoother(refill * 2 - 1)
      const title = (showing < 0 ? SKELETON.title : words.pages[showing].title[row]) * size * VIEW.rows.title * PX
      const sub = (showing < 0 ? SKELETON.sub : words.pages[showing].sub[row]) * size * VIEW.rows.sub * PX
      const y = rowY(row)
      setBar(row * 4, y + BAR.rise, showing < 0 ? title : 0, BAR.title)
      setBar(row * 4 + 1, y - BAR.drop, showing < 0 ? sub : 0, BAR.sub)
      setBar(row * 4 + 2, y + BAR.rise, showing < 0 ? 0 : title, BAR.title)
      setBar(row * 4 + 3, y - BAR.drop, showing < 0 ? 0 : sub, BAR.sub)
      const rgb = showing < 0 ? skeleton : words.pages[showing].rgb[row]
      swatches.setColorAt(row, tint.setRGB(rgb[0], rgb[1], rgb[2]))
      const scale = 0.55 + 0.45 * size
      seat(swatches, row, swatchX, y, 0.0012, scale, scale, 1)
    }
    if (swatches.instanceColor) swatches.instanceColor.needsUpdate = true
  }

  const anchorLoupe = new THREE.Vector3()
  const anchorMatch = new THREE.Vector3()
  const anchorField = display.localToWorld(new THREE.Vector3(screenX(VIEW.field.x + VIEW.field.w - 30), screenY(VIEW.field.y - 7), 0.004))
  const anchorRequest = rail.localToWorld(new THREE.Vector3(centres[8], BASE.h, faceZ))
  let filled = -1
  let drawnClock = -1
  let drawnQuery = ''
  let drawnStrung = -1

  /**
   * Poses the match on the work act's clock. The loupe lifts off the slab, crosses to the portrait, and settles on
   * the cheek, and the sample fills its lens. The five closest pans rise, best match first and highest, the ring
   * arcs from the slab onto the best match, and the stroke of the matched shade is drawn across the tile. After a
   * choice the colours, the pans, and the ring ease to the new match.
   */
  const poseMatch = (work: number) => {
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

    ringAt.x = ease(ringAt.x, panX(best))
    ringAt.z = ease(ringAt.z, panZ(best))
    const landed = glide(work, 0.62, 0.78)
    ring.position.set(
      lerp(RING_REST.x, ringAt.x, landed),
      lerp(0.013, TIN.top + top + 0.014, landed) + 0.2 * 4 * landed * (1 - landed),
      lerp(RING_REST.z, ringAt.z, landed),
    )

    wipe(glide(work, 0.78, 0.9))
  }

  /**
   * Types the search on the last act's clock. The field rests empty outside the last act. After a choice it first
   * clears, then the new word types itself up to where the scroll has reached, pauses and requests included.
   */
  const typeQuery = (journey: boolean, impact: number) => {
    const scrolled = journey ? impact : 0
    const tick = Math.min(dt, 0.05)
    if (query !== wanted) {
      retype = Math.max(0, retype - tick / ERASE)
      if (retype === 0) query = wanted
      settling = true
    } else if (retype < 1) {
      retype = Math.min(1, retype + tick / RETYPE)
      settling = true
    }
    const words = plans.get(query)!
    strung = ease(strung, words.word.length)
    const clock = scrolled <= TYPING.from ? scrolled : lerp(TYPING.from, scrolled, retype)
    if (clock !== drawnClock || query !== drawnQuery || strung !== drawnStrung) {
      drawnClock = clock
      drawnQuery = query
      drawnStrung = strung
      search(words, clock, query !== wanted)
    }
    caret.visible = scrolled > TYPING.from - 0.08
  }

  return world.finish((state) => {
    const { frame } = state
    const journey = frame.mode === 'journey'
    const work = journey ? state.act('work') : 1
    const impact = journey ? state.act('impact') : 1
    dt = frame.dt
    settling = false
    poseMatch(work)
    // The homepage's requests: the four tubes fill together as the last act opens.
    const fill = journey ? glide(impact, 0.05, 0.2) : 1
    if (fill !== filled) {
      filled = fill
      for (let k = 0; k < TUBES; k++) seat(columns, k, tubeX(k), TUBE.foot + TUBE.r, 0, 1, Math.max(0.002, fill * TUBE.column), 1)
    }
    typeQuery(journey, impact)

    anchorLoupe.copy(loupe.position).y += 0.06
    anchorMatch.set(ring.position.x, ring.position.y + 0.02, ring.position.z).applyAxisAngle(THREE.Object3D.DEFAULT_UP, palette.rotation.y).add(palette.position)
    world.anchors.set('loupe', anchorLoupe)
    world.anchors.set('match', anchorMatch)
    // The search callouts point at the phone and the rail once the camera has left the rack.
    const searching = !journey || impact > 0.3
    world.anchors.set('field', searching ? anchorField : null)
    world.anchors.set('request', searching ? anchorRequest : null)
    if (settling) state.busy = true
  }, {
    command(name, value) {
      if (name === 'tone' && /^#[0-9a-f]{6}$/i.test(value)) match(value)
      if (name === 'query' && plans.has(value)) wanted = value
    },
  })
}

export default scene
