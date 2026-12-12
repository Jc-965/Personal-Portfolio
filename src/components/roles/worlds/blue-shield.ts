/**
 * The Blue Shield world: an Android app and the endpoints behind it, as a clinical fitting in enamel and chrome.
 * On a pale tray with a cobalt rim stand a large phone in a dock, a cobalt cabinet of 220 white drawers with a
 * scanner on a rail across its face, and a cobalt safe. The phone is the app, every drawer is an API endpoint, the
 * scanner is the replay engine, the brass key hooked to the phone is the credential, and the safe is the backend.
 * A strip of twelve status lights on the dock stands for the twelve crash and data-integrity risks.
 *
 * In a row the test has just run: the scanner shows NO TOKEN, the drawers that answered anyway stand open and
 * red, and three screens of the payment flow stand beside the phone. On the journey page the arrival
 * opens on the phone and its sign-in screen, widens to the whole tray, and sends the scanner to its starting edge.
 * The work act sweeps the scanner across the cabinet with the token, and a wave of drawers slides out and back
 * behind it, each showing a blue tray. The sign turns over, the scanner sweeps back without the token, and the
 * flawed drawers slide out red and stay out. Then the safe opens, the key travels from the phone into it, the door
 * shuts, the wheel turns, and the open drawers close one by one, each pull lighting blue. The last act returns to
 * the phone. Each billing and payment screen pushes onto the display and leaves as a glass card that stands in a
 * row along a track, one card fills in from its loading skeleton, and the dock's lights turn from amber to blue.
 * Every motion is a function of the journey clock.
 */
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { clamp01, glide, lerp, linear, mulberry32, ramp, smoother } from '../worldkit/math'
import { FONT, type Region } from '../worldkit/text'
import type { Shot } from '../worldkit/rig'
import { createWorld } from '../worldkit/world'
import type { IslandFactory } from '../types'

/** The palette, as sRGB hex. */
const WHITE = '#f4f6f8'
const COBALT = '#143aaf'
const NAVY = '#14296f'
const ACCENT = '#2d7ff9'
const AMBER = '#ff9a14'
const RED = '#ff3b30'
const INK = '#12224f'

/** The tray everything stands on. Its floor is y = 0. */
const TRAY = { x: 0.05, w: 4.7, d: 2.5, z: -0.25, r: 0.46, rim: 0.085 }

/** The cabinet: 22 drawers across and 10 up in a cobalt carcass on a plinth, facing +z. */
const COLS = 22
const ROWS = 10
const DRAWERS = COLS * ROWS
const PITCH = { x: 0.112, y: 0.092 }
const CAB = { x: 0.62, w: 2.66, h: 1.34, d: 0.42, face: -1.0, foot: 0.16 }
const CAB_TOP = CAB.foot + CAB.h
const FIELD_Y = CAB.foot + 0.06
const HEADER_Y = FIELD_Y + ROWS * PITCH.y + 0.18
/** A drawer: its front, the tray behind it, and how far it slides out. Row 0 is the top row. */
const FRONT = { w: 0.103, h: 0.083, t: 0.022 }
const BODY = { w: 0.092, h: 0.07, d: 0.2 }
const TRAVEL = 0.17
const drawerX = (col: number) => CAB.x + (col - (COLS - 1) / 2) * PITCH.x
const drawerY = (row: number) => FIELD_Y + (ROWS - 0.5 - row) * PITCH.y
/** How many drawers answer without the token, and the seed that scatters them. */
const FLAWED = 17
const FLAW_SEED = 2206

/** The scanner: the plane it rides in, the ends of its rail, and the height of its two rails. */
const SCAN = { z: CAB.face + 0.092, left: CAB.x - 1.29, right: CAB.x + 1.29, low: FIELD_Y - 0.03, high: CAB_TOP - 0.035 }
const SIGN = { w: 0.56, h: 0.17, y: CAB_TOP + 0.185 }

/** The phone and its dock. The screen cards have the display's size. */
const DOCK = { x: -1.62, z: 0.4, turn: -0.1, w: 1.0, h: 0.3 }
const SCREEN = { w: 0.52, h: 1.04 }
const PHONE = { w: 0.565, h: 1.1, t: 0.055, lean: 0.14 }
const LIGHTS = 12
/** Where the row of lights lies on the dock's sloped face, measured up the slope from its middle. */
const LIGHT_Y = 0.08
/** The screen cards: where each stands in its row, how it leans, and the track under the row. */
const CARDS = 5
const ROW = { x: -0.83, pitch: 0.535, z: 0.3, turn: -0.12, lean: 0.16, foot: 0.03 }
/** The card that first shows a loading skeleton. */
const SKELETON = 1
/** The key is drawn a little over its modelled size, so it reads from across the tray. */
const KEY_SCALE = 1.15

/** The safe: the backend. Its door hinges on the right and opens toward the front. */
const SAFE = { x: 1.9, z: 0.62, turn: -0.45, w: 0.7, h: 0.8, d: 0.56, foot: 0.04 }
const DOOR = { w: 0.5, h: 0.5, y: 0.37, t: 0.05, swing: 1.72 }

/** The work act's clock: the pass with the token, the sign's flip, the pass without it, and the fix. */
const PASS_ONE = [0.03, 0.31] as const
const FLIP = [0.31, 0.37] as const
const PASS_TWO = [0.37, 0.62] as const
const FIX = { unlock: [0.635, 0.68], open: [0.665, 0.745], carry: [0.69, 0.875], close: [0.875, 0.925], lock: [0.915, 0.96], shut: [0.885, 0.955] } as const
/** How far past the rail's end the wave of drawers runs on, so the last columns finish their slide. */
const TAIL = 1.0
/** The work act's progress a row shows: the end of the pass without the token, with every flawed drawer out. */
const HOME_WORK = 0.6
/** The last act's clock: when each screen pushes onto the phone, and when the skeleton card fills in. */
const CARD_AT = [0.06, 0.16, 0.26, 0.36, 0.46]
const CARD_PUSH = 0.03
const CARD_FLY = 0.09
const FILL = [0.63, 0.75] as const
const LIGHT_AT = (k: number) => 0.1 + k * 0.06
/** How many pitches each row's drawer trails the one above it, and how long one flawed drawer takes to shut. */
const STAGGER = 0.16
const SHUT_SPAN = 0.02
/** What a row shows of the last act: this many cards out, and this many lights already blue. */
const HOME_CARDS = 3
const HOME_LIGHTS = 5

const HOME: Shot = { at: [0.03, 0.65, -0.2], span: [5.0, 2.8], yaw: -0.32, pitch: 0.55, pool: 3.3 }
const KNOTS = [
  { t: 0, shot: { at: [-1.15, 0.8, 0.2], span: [2.5, 2.0], yaw: -0.28, pitch: 0.24, pool: 2.6 } },
  { t: 0.62, shot: { at: [0.03, 0.64, -0.2], span: [4.9, 2.6], yaw: -0.25, pitch: 0.44, pool: 3.3 } },
  { t: 1.1, shot: { at: [CAB.x - 0.42, 0.95, CAB.face], span: [2.2, 1.85], yaw: -0.14, pitch: 0.3, pool: 2.4 } },
  { t: 1.31, shot: { at: [CAB.x + 0.43, 0.95, CAB.face], span: [2.2, 1.85], yaw: 0.06, pitch: 0.3, pool: 2.4 } },
  { t: 1.4, shot: { at: [CAB.x + 0.4, 0.93, CAB.face], span: [2.2, 1.85], yaw: 0.1, pitch: 0.26, pool: 2.4 } },
  { t: 1.57, shot: { at: [CAB.x - 0.22, 0.93, CAB.face], span: [2.75, 1.9], yaw: -0.1, pitch: 0.3, pool: 2.4 } },
  { t: 1.74, shot: { at: [0.35, 0.7, 0.35], span: [3.75, 1.95], yaw: -0.14, pitch: 0.32, pool: 3 } },
  { t: 1.87, shot: { at: [1.3, 0.56, 0.4], span: [2.5, 1.65], yaw: -0.32, pitch: 0.3, pool: 2.6 } },
  { t: 1.96, shot: { at: [0.9, 0.75, -0.3], span: [3.4, 2.1], yaw: -0.22, pitch: 0.32, pool: 3 } },
  { t: 2.12, shot: { at: [-1.05, 0.76, 0.35], span: [2.4, 1.85], yaw: -0.2, pitch: 0.24, pool: 2.4 } },
  { t: 2.36, shot: { at: [-0.3, 0.68, 0.3], span: [2.9, 1.75], yaw: -0.08, pitch: 0.28, pool: 2.6 } },
  { t: 2.58, shot: { at: [-0.15, 0.68, 0.3], span: [3.9, 1.85], yaw: -0.12, pitch: 0.32, pool: 3 } },
  { t: 2.74, shot: { at: [-0.95, 0.6, 0.4], span: [2.4, 1.7], yaw: -0.24, pitch: 0.3, pool: 2.4 } },
  { t: 2.95, shot: { at: [0.03, 0.64, -0.2], span: [5.0, 2.75], yaw: -0.3, pitch: 0.52, pool: 3.3 } },
] as const

/** Traces a rectangle with rounded corners, centred on (cx, cy), onto `path`. */
function trace<T extends THREE.Path>(path: T, w: number, h: number, r: number, cx = 0, cy = 0): T {
  const x = cx - w / 2
  const y = cy - h / 2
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
 * faces shade flat, so an enamelled face reflects the lamp evenly.
 */
function extrude(shape: THREE.Shape, height: number, bevel: number, curve = 12): THREE.BufferGeometry {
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
const lathe = (profile: readonly (readonly [number, number])[], segments = 32) => new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segments)

/** A smooth minimum and maximum of two values, which round the corner where one takes over from the other. */
const smin = (a: number, b: number, k: number) => {
  const h = clamp01(0.5 + (0.5 * (b - a)) / k)
  return lerp(b, a, h) - k * h * (1 - h)
}
const smax = (a: number, b: number, k: number) => -smin(-a, -b, k)

/** The drawers that answer without the token: a seeded scatter in which no two touch, kept clear of the corners. */
function pickFlawed(): number[] {
  const random = mulberry32(FLAW_SEED)
  const picked: number[] = []
  for (let tries = 0; picked.length < FLAWED && tries < 4000; tries++) {
    const col = 1 + Math.floor(random() * (COLS - 2))
    const row = 1 + Math.floor(random() * (ROWS - 2))
    if (picked.some((other) => Math.abs((other % COLS) - col) < 2 && Math.abs(Math.floor(other / COLS) - row) < 2)) continue
    picked.push(row * COLS + col)
  }
  // Left to right, so they close in order.
  return picked.sort((p, q) => (p % COLS) - (q % COLS) || p - q)
}

/** Capitals with tracking, centred on (x, y) or starting at x. */
function spaced(g: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, tracking: number, weight: number, family: string, align: 'center' | 'left' = 'center') {
  g.font = `${weight} ${size}px ${family}`
  g.textBaseline = 'middle'
  g.textAlign = 'left'
  const gap = size * tracking
  const widths = Array.from(text, (c) => g.measureText(c).width)
  let at = align === 'left' ? x : x - (widths.reduce((sum, w) => sum + w, 0) + gap * (text.length - 1)) / 2
  Array.from(text).forEach((c, i) => {
    g.fillText(c, at, y)
    at += widths[i] + gap
  })
}

/** A filled rectangle with rounded corners. */
function pill(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, fill: string) {
  g.fillStyle = fill
  g.beginPath()
  g.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2))
  g.fill()
}

/** A key drawn as an icon, its bow at (x, y) and its blade to the right. */
function keyIcon(g: CanvasRenderingContext2D, x: number, y: number, s: number, color: string) {
  g.strokeStyle = color
  g.fillStyle = color
  g.lineWidth = s * 0.24
  g.lineCap = 'round'
  g.beginPath()
  g.arc(x, y, s * 0.42, 0, Math.PI * 2)
  g.stroke()
  g.beginPath()
  g.moveTo(x + s * 0.42, y)
  g.lineTo(x + s * 1.75, y)
  g.stroke()
  g.fillRect(x + s * 1.2, y, s * 0.2, s * 0.5)
  g.fillRect(x + s * 1.55, y, s * 0.2, s * 0.38)
}

/** The screens' colours. */
const UI = { page: '#eff2f8', card: '#ffffff', title: '#0f1f4d', text: '#5a6788', bar: '#bcc8de', soft: '#d3dcec', dark: '#1b2c5e', blue: ACCENT }
type Screen = { title: string[]; step: number; button?: string; body: (g: CanvasRenderingContext2D) => void }

/** Paints one 400 by 800 screen: a status bar, the flow's step marks, a large title, a body, and one button. */
function paintScreen(g: CanvasRenderingContext2D, w: number, h: number, screen: Screen, skeleton = false) {
  g.fillStyle = UI.page
  g.fillRect(0, 0, w, h)
  // The status bar holds plain marks, with room for the camera at its centre.
  pill(g, 28, 24, 46, 12, 6, UI.bar)
  pill(g, w - 100, 24, 28, 12, 6, UI.bar)
  pill(g, w - 64, 22, 36, 16, 5, UI.bar)
  if (screen.step >= 0) for (let k = 0; k < CARDS; k++) pill(g, 28 + k * 70, 72, 62, 8, 4, k === screen.step ? UI.blue : k < screen.step ? '#9cc3fb' : UI.soft)
  g.fillStyle = UI.title
  g.textAlign = 'left'
  g.textBaseline = 'alphabetic'
  g.font = `600 58px ${FONT.display}`
  screen.title.forEach((line, k) => g.fillText(line, 26, 152 + k * 60))
  if (skeleton) {
    // The loading skeleton: pale blocks where the content will be, and a spinner that has stopped part way.
    for (const [y, height] of [[268, 150], [438, 70], [524, 70]]) pill(g, 28, y, w - 56, height, 22, UI.soft)
    g.lineWidth = 12
    g.lineCap = 'round'
    g.strokeStyle = '#c3cee2'
    g.beginPath()
    g.arc(w / 2, 343, 38, 0, Math.PI * 2)
    g.stroke()
    g.strokeStyle = UI.blue
    g.beginPath()
    g.arc(w / 2, 343, 38, -Math.PI / 2, Math.PI * 0.35)
    g.stroke()
    pill(g, 28, 684, w - 56, 72, 22, UI.soft)
    return
  }
  screen.body(g)
  if (screen.button) {
    pill(g, 28, 684, w - 56, 72, 22, UI.blue)
    g.fillStyle = '#ffffff'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.font = `600 30px ${FONT.display}`
    g.fillText(screen.button, w / 2, 722)
  }
}

/** A white card on a screen, with a soft shadow under it. */
function panel(g: CanvasRenderingContext2D, y: number, height: number, selected = false) {
  g.save()
  g.shadowColor = 'rgba(20, 40, 100, 0.14)'
  g.shadowBlur = 18
  g.shadowOffsetY = 6
  pill(g, 28, y, 344, height, 22, UI.card)
  g.restore()
  if (selected) {
    g.strokeStyle = UI.blue
    g.lineWidth = 4
    g.beginPath()
    g.roundRect(30, y + 2, 340, height - 4, 20)
    g.stroke()
  }
}

/** A small label in a screen's own type. */
function label(g: CanvasRenderingContext2D, text: string, x: number, y: number, size = 24, color = UI.text) {
  g.fillStyle = color
  g.textAlign = 'left'
  g.textBaseline = 'middle'
  g.font = `500 ${size}px ${FONT.display}`
  g.fillText(text, x, y)
}

/** The sign-in screen the phone shows first, and the five screens of the billing and payment flow. */
const SIGN_IN: Screen = {
  title: ['Sign in'], step: -1, button: 'Sign in',
  body: (g) => {
    pill(g, 28, 176, 210, 14, 7, UI.bar)
    for (const y of [270, 392]) {
      pill(g, 28, y - 34, 90, 12, 6, UI.bar)
      g.strokeStyle = '#c3cee3'
      g.lineWidth = 3
      g.beginPath()
      g.roundRect(29, y, 342, 72, 20)
      g.stroke()
      if (y === 270) pill(g, 50, y + 28, 170, 16, 8, UI.dark)
      else for (let k = 0; k < 7; k++) pill(g, 50 + k * 26, y + 27, 16, 16, 8, UI.dark)
    }
    pill(g, 130, 600, 140, 12, 6, UI.bar)
  },
}
const FLOW: Screen[] = [
  {
    title: ['Billing'], step: 0, button: 'Amount due',
    body: (g) => {
      panel(g, 210, 176)
      pill(g, 52, 238, 120, 12, 6, UI.bar)
      pill(g, 52, 268, 196, 40, 12, UI.dark)
      pill(g, 52, 332, 150, 12, 6, UI.bar)
      pill(g, 286, 326, 62, 26, 13, '#d9e8ff')
      for (let k = 0; k < 3; k++) {
        const y = 416 + k * 84
        panel(g, y, 68)
        pill(g, 46, y + 16, 36, 36, 18, k === 0 ? '#d9e8ff' : UI.soft)
        pill(g, 98, y + 18, 130, 12, 6, UI.dark)
        pill(g, 98, y + 40, 84, 10, 5, UI.bar)
        pill(g, 290, y + 27, 58, 14, 7, UI.bar)
      }
    },
  },
  {
    title: ['Amount due'], step: 1, button: 'Payment method',
    body: (g) => {
      panel(g, 216, 220)
      pill(g, 140, 250, 120, 12, 6, UI.bar)
      pill(g, 76, 290, 248, 64, 18, UI.dark)
      pill(g, 120, 382, 160, 12, 6, UI.bar)
      panel(g, 462, 76, true)
      pill(g, 50, 486, 28, 28, 14, UI.blue)
      pill(g, 96, 493, 150, 14, 7, UI.dark)
      panel(g, 558, 76)
      g.strokeStyle = UI.bar
      g.lineWidth = 4
      g.beginPath()
      g.arc(64, 596, 12, 0, Math.PI * 2)
      g.stroke()
      pill(g, 96, 589, 110, 14, 7, UI.bar)
    },
  },
  {
    title: ['Payment', 'method'], step: 2, button: 'Review',
    body: (g) => {
      for (let k = 0; k < 3; k++) {
        const y = 262 + k * 132
        panel(g, y, 108, k === 0)
        pill(g, 50, y + 30, 70, 48, 10, k === 0 ? UI.blue : UI.soft)
        pill(g, 58, y + 60, 26, 8, 4, k === 0 ? '#ffffff' : UI.bar)
        pill(g, 138, y + 34, 132, 14, 7, UI.dark)
        pill(g, 138, y + 62, 88, 11, 5, UI.bar)
        g.lineWidth = 4
        g.strokeStyle = k === 0 ? UI.blue : UI.bar
        g.beginPath()
        g.arc(332, y + 54, 14, 0, Math.PI * 2)
        g.stroke()
        if (k === 0) pill(g, 324, y + 46, 16, 16, 8, UI.blue)
      }
    },
  },
  {
    title: ['Review'], step: 3, button: 'Pay now',
    body: (g) => {
      panel(g, 210, 428)
      label(g, 'Amount due', 52, 256)
      pill(g, 52, 284, 180, 34, 10, UI.dark)
      pill(g, 52, 356, 296, 3, 1, UI.soft)
      label(g, 'Payment method', 52, 400)
      pill(g, 52, 430, 62, 42, 9, UI.blue)
      pill(g, 130, 436, 140, 13, 6, UI.dark)
      pill(g, 130, 458, 90, 10, 5, UI.bar)
      pill(g, 52, 508, 296, 3, 1, UI.soft)
      for (let k = 0; k < 2; k++) {
        pill(g, 52, 544 + k * 40, 110 + k * 30, 12, 6, UI.bar)
        pill(g, 280, 544 + k * 40, 68, 12, 6, k === 1 ? UI.dark : UI.bar)
      }
    },
  },
  {
    title: ['Payment', 'sent'], step: 4,
    body: (g) => {
      g.fillStyle = '#dbe9ff'
      g.beginPath()
      g.arc(200, 400, 118, 0, Math.PI * 2)
      g.fill()
      g.fillStyle = UI.blue
      g.beginPath()
      g.arc(200, 400, 88, 0, Math.PI * 2)
      g.fill()
      g.strokeStyle = '#ffffff'
      g.lineWidth = 20
      g.lineCap = 'round'
      g.lineJoin = 'round'
      g.beginPath()
      g.moveTo(158, 404)
      g.lineTo(188, 434)
      g.lineTo(246, 370)
      g.stroke()
      panel(g, 566, 150)
      for (let k = 0; k < 3; k++) {
        pill(g, 52, 596 + k * 38, 100 + k * 22, 12, 6, UI.bar)
        pill(g, 264, 596 + k * 38, 84, 12, 6, k === 0 ? UI.dark : UI.bar)
      }
    },
  },
]

const scene: IslandFactory = (ctx) => {
  const world = createWorld(ctx, {
    look: {
      keyFrom: [-0.42, 0.8, 0.7], key: '#fff9f0', keyPower: 1.5,
      sky: '#eef4ff', ground: '#b4c6ea', fillPower: 0.5,
      boxFrom: [0.55, 0.62, 0.55], box: '#eaf2ff', boxPower: 2.3,
      room: 2.1, backdrop: '#000000', fog: [16, 44], ao: [-0.05, 0.22, 0.26], poolDim: 0.7,
    },
    home: HOME,
    knots: KNOTS,
    atlas: [2048, 2048],
  })
  const { atlas } = world
  const pose = new THREE.Object3D()
  const tint = new THREE.Color()
  const put = <T extends THREE.Object3D>(parent: THREE.Object3D, object: T, x: number, y: number, z: number) => {
    object.position.set(x, y, z)
    parent.add(object)
    return object
  }
  /** Sets instance `index` of `mesh` to a position and a scale. */
  const seat = (mesh: THREE.InstancedMesh, index: number, x: number, y: number, z: number, s = 1) => {
    pose.position.set(x, y, z)
    pose.scale.setScalar(s)
    pose.updateMatrix()
    mesh.setMatrixAt(index, pose.matrix)
    mesh.instanceMatrix.needsUpdate = true
  }
  const stand = (at: { x: number; z: number; turn?: number }) => {
    const group = new THREE.Group()
    group.position.set(at.x, 0, at.z)
    group.rotation.y = at.turn ?? 0
    world.scene.add(group)
    return group
  }

  // Surfaces. Fixed enamel carries a slight orange peel under its clear coat. Parts that slide stay plain, since
  // a pattern on an instance is placed by the instance's position.
  const gloss = world.surface({ color: WHITE, roughness: 0.2, coat: 0.85, shadow: 0.35 })
  const cobalt = world.surface({ color: COBALT, tone: '#12349f', pattern: 'mottled', scale: 1.1, roughness: 0.28, coat: 0.5, bump: 0.1 })
  const navy = world.surface({ color: NAVY, roughness: 0.45, coat: 0.3 })
  const pale = world.surface({ color: '#cfdef4', tone: '#a9c0e6', pattern: 'mat', scale: 8, roughness: 0.3, coat: 0.6, bump: 0.05, shadow: 0.85 })
  const chrome = world.surface({ color: '#eef2f6', roughness: 0.07, metalness: 1 })
  const steel = world.surface({ color: '#dfe5ec', pattern: 'brushed', scale: 2, roughness: 0.32, metalness: 1, bump: 0.25 })
  const brass = world.surface({ color: '#e6b548', roughness: 0.2, metalness: 1 })
  const rubber = world.surface({ color: '#222a3a', roughness: 0.85 })
  const lettering = (ink: string) => world.surface({ color: '#000000', map: atlas.texture, mapMode: 'decal', ink, roughness: 0.6, coat: 0.1, decal: true })
  const whiteInk = lettering('#ffffff')
  const darkInk = lettering(INK)
  const flat = (geometry: THREE.BufferGeometry) => geometry.rotateX(-Math.PI / 2)

  // Print. The five flow screens come first, then the sign-in screen and the skeleton, then the lettering.
  const screenPrints = FLOW.map((screen) => atlas.draw(400, 800, (g, w, h) => paintScreen(g, w, h, screen)))
  const signInPrint = atlas.draw(400, 800, (g, w, h) => paintScreen(g, w, h, SIGN_IN))
  const skeletonPrint = atlas.draw(400, 800, (g, w, h) => paintScreen(g, w, h, FLOW[SKELETON], true))
  const CELL = { w: 55, h: 24 }
  const labelPrint = atlas.draw(COLS * CELL.w, ROWS * CELL.h, (g) => {
    g.fillStyle = '#fff'
    g.font = `700 18px ${FONT.mono}`
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    for (let i = 0; i < DRAWERS; i++) g.fillText(String(i + 1).padStart(3, '0'), ((i % COLS) + 0.5) * CELL.w, (Math.floor(i / COLS) + 0.5) * CELL.h + 1)
  })
  const titlePrint = atlas.draw(860, 112, (g, _w, h) => {
    g.fillStyle = '#fff'
    spaced(g, 'API ENDPOINTS', 2, h / 2 + 4, 84, 0.1, 700, FONT.display, 'left')
  })
  const countPrint = atlas.draw(330, 140, (g, w, h) => {
    g.fillStyle = '#fff'
    g.font = `700 132px ${FONT.display}`
    g.textAlign = 'right'
    g.textBaseline = 'middle'
    g.fillText('220+', w - 2, h / 2 + 6)
  })
  const signPrint = (text: string, back: string, fore: string, crossed: boolean) => atlas.draw(448, 136, (g, w, h) => {
    pill(g, 0, 0, w, h, 26, back)
    keyIcon(g, 50, h / 2 - 6, 26, fore)
    if (crossed) {
      g.strokeStyle = fore
      g.lineWidth = 9
      g.beginPath()
      g.moveTo(32, h - 22)
      g.lineTo(110, 24)
      g.stroke()
    }
    g.fillStyle = fore
    spaced(g, text, 124, h / 2 + 3, 42, 0.06, 700, FONT.display, 'left')
  })
  const withPrint = signPrint('WITH TOKEN', ACCENT, '#ffffff', false)
  const withoutPrint = signPrint('NO TOKEN', AMBER, INK, true)
  const plate = (text: string, size: number) => atlas.draw(Math.round(text.length * size * 0.78 + 40), Math.round(size * 1.5), (g, w, h) => {
    g.fillStyle = '#fff'
    spaced(g, text, w / 2, h / 2 + 3, size, 0.14, 700, FONT.display)
  })
  const replayPrint = plate('REPLAY ENGINE', 40)
  const appPrint = plate('APP', 72)
  const backendPrint = plate('BACKEND', 64)
  const credentialPrint = plate('CREDENTIAL', 36)
  const chevronPrint = atlas.draw(96, 96, (g, w, h) => {
    g.strokeStyle = '#fff'
    g.lineWidth = 16
    g.lineCap = 'round'
    g.lineJoin = 'round'
    g.beginPath()
    g.moveTo(w * 0.34, h * 0.2)
    g.lineTo(w * 0.68, h * 0.5)
    g.lineTo(w * 0.34, h * 0.8)
    g.stroke()
  })

  // The tray: a pale enamel floor inside a rolled cobalt rim, floating on the page.
  put(world.scene, world.mesh(lying(rounded(TRAY.w - 0.1, TRAY.d - 0.1, TRAY.r - 0.05), 0.12, 0.01, 14), pale), TRAY.x, -0.12, TRAY.z)
  const rim = rounded(TRAY.w, TRAY.d, TRAY.r)
  rim.holes.push(trace(new THREE.Path(), TRAY.w - TRAY.rim * 2, TRAY.d - TRAY.rim * 2, TRAY.r - TRAY.rim))
  put(world.scene, world.mesh(lying(rim, 0.21, 0.03, 14), cobalt), TRAY.x, -0.16, TRAY.z)

  // The cabinet: a cobalt carcass on an inset plinth, a darker field behind the drawers, and the header's lettering.
  const carcassZ = CAB.face - CAB.d / 2
  put(world.scene, world.box(CAB.w, CAB.h, CAB.d, cobalt, 0.035), CAB.x, CAB.foot + CAB.h / 2, carcassZ)
  put(world.scene, world.box(CAB.w - 0.16, CAB.foot, CAB.d - 0.1, navy, 0.01), CAB.x, CAB.foot / 2, carcassZ)
  put(world.scene, world.bare(world.mesh(new THREE.PlaneGeometry(COLS * PITCH.x + 0.024, ROWS * PITCH.y + 0.024), navy)), CAB.x, FIELD_Y + (ROWS * PITCH.y) / 2, CAB.face + 0.0015)
  put(world.scene, world.bare(world.mesh(atlas.plane(titlePrint, 1.5), whiteInk)), CAB.x - 0.31, HEADER_Y, CAB.face + 0.002)
  put(world.scene, world.bare(world.mesh(atlas.plane(countPrint, 0.56), whiteInk)), CAB.x + 0.93, HEADER_Y, CAB.face + 0.002)

  // The drawers. Each is a white front with a chrome pull and a label holder, on an open blue tray with a lit
  // lining. A drawer's pull lights blue while it answers as it should. A flawed drawer also has a red shell that
  // shows while it answers without the token.
  // Every part of a drawer shares one position, so sliding a drawer writes one number into each part's matrix.
  const flawed = pickFlawed()
  const flawOf = new Int16Array(DRAWERS).fill(-1)
  flawed.forEach((drawer, k) => { flawOf[drawer] = k })
  const faceZ = 0.003 + FRONT.t
  const WALL = 0.006
  const fronts = world.instances(new RoundedBoxGeometry(FRONT.w, FRONT.h, FRONT.t, 1, 0.007).translate(0, 0, 0.003 + FRONT.t / 2), gloss, DRAWERS)
  const bodies = world.instances(mergeGeometries([
    new THREE.BoxGeometry(WALL, BODY.h, BODY.d).translate(-BODY.w / 2 + WALL / 2, 0, -BODY.d / 2),
    new THREE.BoxGeometry(WALL, BODY.h, BODY.d).translate(BODY.w / 2 - WALL / 2, 0, -BODY.d / 2),
    new THREE.BoxGeometry(BODY.w, BODY.h, WALL).translate(0, 0, -BODY.d + WALL / 2),
    new THREE.BoxGeometry(BODY.w, WALL, BODY.d).translate(0, -BODY.h / 2 + WALL / 2, -BODY.d / 2),
  ]).translate(0, -0.004, 0.004), gloss, DRAWERS)
  const linings = world.instances(new THREE.BoxGeometry(BODY.w - WALL * 2, 0.05, BODY.d - WALL - 0.004).translate(0, -0.01, -BODY.d / 2 + 0.004), world.surface({ color: '#000000', emissive: '#ffffff', glow: 1, roughness: 1, shadow: 0 }), DRAWERS)
  const pulls = world.instances(lathe([[0.0085, 0], [0.0085, 0.003], [0.0045, 0.006], [0.0045, 0.012], [0.0115, 0.016], [0.0125, 0.021], [0.009, 0.0255], [0, 0.027]], 12).rotateX(Math.PI / 2).translate(0, -0.02, faceZ), chrome, DRAWERS)
  const holders = world.instances(new THREE.BoxGeometry(0.066, 0.03, 0.004).translate(0, 0.019, faceZ + 0.002), chrome, DRAWERS)
  const beacons = world.instances(new THREE.SphereGeometry(0.0175, 10, 6).scale(1, 1, 0.8).translate(0, -0.02, faceZ + 0.018), world.surface({ color: '#0a1a40', emissive: '#3d8bff', glow: 2.2, roughness: 0.3, shadow: 0 }), DRAWERS)
  const alarms = world.instances(new THREE.BoxGeometry(BODY.w + 0.003, BODY.h + 0.003, BODY.d).translate(0, -0.004, -BODY.d / 2 + 0.004), world.surface({ color: '#3a0605', emissive: RED, glow: 1.5, roughness: 0.5, shadow: 0 }), FLAWED)
  const drawerParts = [fronts, bodies, linings, pulls, holders]
  world.scene.add(fronts, bodies, world.bare(linings), world.bare(pulls), world.bare(holders), world.bare(beacons), world.bare(alarms))
  const LINING = [0.04, 0.3, 1.35] as const
  const random = mulberry32(31)
  for (let i = 0; i < DRAWERS; i++) {
    const x = drawerX(i % COLS)
    const y = drawerY(Math.floor(i / COLS))
    for (const part of drawerParts) seat(part, i, x, y, CAB.face)
    seat(beacons, i, x, y, CAB.face, 0)
    fronts.setColorAt(i, tint.setScalar(0.955 + random() * 0.045))
    linings.setColorAt(i, tint.setRGB(...LINING))
    bodies.setColorAt(i, tint.setRGB(0.1, 0.36, 1))
  }

  // The label cards: one mesh of 220 paper cards, each printed with its endpoint's number. A card's four corners
  // move with its drawer.
  const CARD_Z = CAB.face + faceZ + 0.0046
  const labelPosition = new Float32Array(DRAWERS * 12)
  const labelUv = new Float32Array(DRAWERS * 8)
  const labelIndex: number[] = []
  for (let i = 0; i < DRAWERS; i++) {
    const col = i % COLS
    const row = Math.floor(i / COLS)
    const x = drawerX(col)
    const y = drawerY(row) + 0.019
    const u0 = lerp(labelPrint.u0, labelPrint.u1, col / COLS)
    const u1 = lerp(labelPrint.u0, labelPrint.u1, (col + 1) / COLS)
    const vTop = lerp(labelPrint.v1, labelPrint.v0, row / ROWS)
    const vLow = lerp(labelPrint.v1, labelPrint.v0, (row + 1) / ROWS)
    labelPosition.set([x - 0.029, y - 0.0115, CARD_Z, x + 0.029, y - 0.0115, CARD_Z, x + 0.029, y + 0.0115, CARD_Z, x - 0.029, y + 0.0115, CARD_Z], i * 12)
    labelUv.set([u0, vLow, u1, vLow, u1, vTop, u0, vTop], i * 8)
    labelIndex.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3)
  }
  const labelGeometry = new THREE.BufferGeometry()
  const labelAttribute = new THREE.BufferAttribute(labelPosition, 3).setUsage(THREE.DynamicDrawUsage)
  labelGeometry.setAttribute('position', labelAttribute)
  labelGeometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(DRAWERS * 12).map((_, k) => (k % 3 === 2 ? 1 : 0)), 3))
  labelGeometry.setAttribute('uv', new THREE.BufferAttribute(labelUv, 2))
  labelGeometry.setIndex(labelIndex)
  const labels = world.bare(world.mesh(labelGeometry, world.surface({ color: '#fbf8ef', tone: '#ece5d3', pattern: 'paper', scale: 9, roughness: 0.85, bump: 0.15, map: atlas.texture, mapMode: 'ink', ink: INK, shadow: 0.35 })))
  labels.frustumCulled = false
  world.scene.add(labels)

  // Glows: soft additive light around the scanner's strip, the status lights, and the safe's lamp.
  const glow = world.ink({ capacity: 40, color: '#ffffff', width: 0.012, blend: 'light', power: 1.1, halo: 6, minPx: 0.5 })
  const origin = new THREE.Vector3()

  // The rail: two chrome rods across the cabinet's face, held off it by a bracket at each end.
  const railLength = CAB.w + 0.02
  const rod = () => new THREE.CylinderGeometry(0.011, 0.011, railLength, 14).rotateZ(Math.PI / 2)
  const railParts: THREE.BufferGeometry[] = [rod().translate(CAB.x, SCAN.low, SCAN.z), rod().translate(CAB.x, SCAN.high, SCAN.z)]
  for (const x of [CAB.x - CAB.w / 2 + 0.02, CAB.x + CAB.w / 2 - 0.02]) for (const y of [SCAN.low, SCAN.high]) railParts.push(new THREE.BoxGeometry(0.03, 0.05, 0.11).translate(x, y, SCAN.z - 0.045))
  world.scene.add(world.mesh(mergeGeometries(railParts), chrome))

  // The scanner, which is the replay engine: a bar between the rails with a lit strip down its face, a carriage
  // with its name plate, and a sign in a yoke above the cabinet that turns over to change its state.
  const scanner = put(world.scene, new THREE.Group(), SCAN.left, 0, SCAN.z)
  const barLength = SCAN.high - SCAN.low
  const barY = (SCAN.high + SCAN.low) / 2
  put(scanner, world.box(0.068, barLength + 0.06, 0.036, cobalt, 0.012), 0, barY, -0.004)
  const stripMaterial = world.studio.surface({ color: '#05102e', emissive: '#ffffff', glow: 1, roughness: 0.4, shadow: 0 })
  put(scanner, world.bare(world.mesh(new THREE.PlaneGeometry(0.03, barLength - 0.12), stripMaterial)), 0, barY - 0.01, 0.0145)
  put(scanner, world.box(0.46, 0.1, 0.07, cobalt, 0.014), 0, SCAN.high, 0)
  put(scanner, world.box(0.13, 0.05, 0.06, cobalt, 0.012), 0, SCAN.low, 0)
  put(scanner, world.bare(world.box(0.42, 0.07, 0.006, steel, 0.002)), 0, SCAN.high, 0.037)
  put(scanner, world.bare(world.mesh(atlas.plane(replayPrint, 0.39), darkInk)), 0, SCAN.high, 0.0405)
  const yokeY = SCAN.high + 0.06
  const post = SIGN.y - yokeY
  put(scanner, world.mesh(mergeGeometries([
    new THREE.BoxGeometry(SIGN.w + 0.1, 0.022, 0.03).translate(0, yokeY, 0),
    new THREE.CylinderGeometry(0.009, 0.009, post, 10).translate(-SIGN.w / 2 - 0.035, yokeY + post / 2, 0),
    new THREE.CylinderGeometry(0.009, 0.009, post, 10).translate(SIGN.w / 2 + 0.035, yokeY + post / 2, 0),
    new THREE.CylinderGeometry(0.012, 0.012, SIGN.w + 0.09, 10).rotateZ(Math.PI / 2).translate(0, SIGN.y, 0),
  ]), chrome), 0, 0, 0)
  const sign = put(scanner, new THREE.Group(), 0, SIGN.y, 0)
  sign.add(world.box(SIGN.w, SIGN.h, 0.032, gloss, 0.012))
  const lit = world.surface({ color: '#000000', map: atlas.texture, mapMode: 'print', style: 'flat', shadow: 0 })
  put(sign, world.bare(world.mesh(atlas.plane(withPrint, SIGN.w - 0.03), lit)), 0, 0, 0.0166)
  put(sign, world.bare(world.mesh(atlas.plane(withoutPrint, SIGN.w - 0.03).rotateX(Math.PI), lit)), 0, 0, -0.0166)
  const scanGlow = [ACCENT, AMBER].map((color) => glow.line([origin, origin], { color, width: 1.5 }))
  const BLUE_LIGHT = linear('#58a2ff')
  const AMBER_LIGHT = linear(AMBER)


  // The dock: a cobalt block with a sloped front that carries the twelve status lights and the name plate, and a
  // wedge that the phone leans on.
  const easel = stand(DOCK)
  const dockProfile = new THREE.Shape([new THREE.Vector2(-0.34, 0), new THREE.Vector2(0.26, 0), new THREE.Vector2(0.26, DOCK.h), new THREE.Vector2(-0.12, DOCK.h), new THREE.Vector2(-0.34, 0.07)])
  const run = 0.5 * Math.tan(PHONE.lean)
  const wedgeProfile = new THREE.Shape([new THREE.Vector2(0.03, DOCK.h - 0.01), new THREE.Vector2(0.24, DOCK.h - 0.01), new THREE.Vector2(0.08 + run, DOCK.h + 0.5), new THREE.Vector2(0.03 + run, DOCK.h + 0.5)])
  easel.add(world.mesh(extrude(dockProfile, DOCK.w, 0.016, 4).rotateY(Math.PI / 2).translate(-DOCK.w / 2, 0, 0), cobalt))
  easel.add(world.mesh(extrude(wedgeProfile, 0.26, 0.012, 4).rotateY(Math.PI / 2).translate(-0.13, 0, 0), cobalt))
  put(easel, world.box(0.5, 0.03, 0.022, chrome, 0.008), 0, DOCK.h + 0.015, -0.03 + PHONE.t + 0.022)
  const slope = put(easel, new THREE.Group(), 0, 0.185, 0.23)
  slope.rotation.x = -0.763
  put(slope, world.box(0.92, 0.078, 0.008, world.surface({ color: '#0c1633', roughness: 0.15, coat: 0.8 }), 0.003), 0, LIGHT_Y, 0.003)
  put(slope, world.bare(world.box(0.4, 0.125, 0.008, steel, 0.003)), 0, -0.07, 0.003)
  put(slope, world.bare(world.mesh(atlas.plane(appPrint, 0.2), darkInk)), 0, -0.07, 0.0075)
  const lights = world.instances(new THREE.SphereGeometry(0.024, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2).scale(1, 1, 0.75), world.surface({ color: '#0d1322', emissive: '#ffffff', glow: 1, roughness: 0.25, coat: 0.6, shadow: 0 }), LIGHTS)
  const lightX = (k: number) => (k - (LIGHTS - 1) / 2) * 0.072
  for (let k = 0; k < LIGHTS; k++) seat(lights, k, lightX(k), LIGHT_Y, 0.007)
  slope.add(world.bare(lights))
  const LIGHT = { amber: linear(AMBER).map((c) => c * 1.9), blue: linear('#3f8cff').map((c) => c * 2.4) }

  // The phone: a metal body, a dark face, the screens stacked behind a mask with rounded corners, a camera, a
  // glass, and a hook on its side that holds the key.
  const phone = put(easel, new THREE.Group(), 0, DOCK.h, -0.03)
  phone.rotation.x = -PHONE.lean
  const face = rounded(PHONE.w - 0.02, PHONE.h - 0.02, 0.05)
  const mask = rounded(PHONE.w - 0.02, PHONE.h - 0.02, 0.05)
  mask.holes.push(trace(new THREE.Path(), SCREEN.w - 0.008, SCREEN.h - 0.008, 0.036))
  const black = world.surface({ color: '#0b0d12', roughness: 0.12, coat: 1 })
  const metal = world.surface({ color: '#cfd8e6', roughness: 0.3, metalness: 0.85 })
  put(phone, world.mesh(extrude(rounded(PHONE.w, PHONE.h, 0.06), PHONE.t, 0.014, 12), metal), 0, PHONE.h / 2, 0)
  put(phone, world.bare(world.mesh(new THREE.ShapeGeometry(face, 12), black)), 0, PHONE.h / 2, PHONE.t + 0.0006)
  put(phone, world.bare(world.mesh(new THREE.ShapeGeometry(mask, 12), black)), 0, PHONE.h / 2, PHONE.t + 0.0056)
  put(phone, world.bare(world.mesh(new THREE.CircleGeometry(0.014, 20), black)), 0, PHONE.h / 2 + SCREEN.h / 2 - 0.034, PHONE.t + 0.006)
  put(phone, world.bare(world.mesh(new THREE.ShapeGeometry(face, 12), world.surface({ color: '#ffffff', opacity: 0.02, roughness: 0.03, coat: 1, shadow: 0 }))), 0, PHONE.h / 2, PHONE.t + 0.0064).renderOrder = 12
  for (const [y, length] of [[0.74, 0.16], [0.56, 0.09]]) put(phone, world.bare(world.box(0.012, length, 0.02, metal, 0.005)), PHONE.w / 2 + 0.002, y, PHONE.t / 2)
  const HOOK = { x: PHONE.w / 2 + 0.11, y: 0.93 }
  put(phone, world.mesh(mergeGeometries([
    new THREE.BoxGeometry(0.13, 0.02, 0.012).translate(PHONE.w / 2 + 0.055, HOOK.y, PHONE.t / 2),
    new THREE.CylinderGeometry(0.009, 0.009, 0.06, 10).rotateX(Math.PI / 2).translate(HOOK.x, HOOK.y, PHONE.t / 2 + 0.03),
    new THREE.SphereGeometry(0.013, 10, 8).translate(HOOK.x, HOOK.y, PHONE.t / 2 + 0.06),
  ]), chrome), 0, 0, 0)
  // Every screen hangs from the display's right edge, so a new one pushes in from the right as a page does.
  const screenPlane = (region: Region, k: number) => {
    const material = world.studio.surface({ color: '#000000', map: atlas.texture, mapMode: 'print', style: 'flat', shadow: 0 })
    const mesh = put(phone, world.bare(world.mesh(atlas.fit(new THREE.PlaneGeometry(SCREEN.w, SCREEN.h).translate(-SCREEN.w / 2, 0, 0), region), material)), SCREEN.w / 2, PHONE.h / 2, PHONE.t + 0.0016 + k * 0.0006)
    mesh.renderOrder = 2 + k
    return { mesh, material, region }
  }
  const signIn = screenPlane(signInPrint, 0)
  const pages = screenPrints.map((region, k) => screenPlane(k === SKELETON ? skeletonPrint : region, k + 1))

  // The screen cards: glass slabs the size of the display, each printed with one screen of the flow. They stand
  // between two chrome rails on a track whose chevrons join each screen to the next.
  easel.updateWorldMatrix(true, true)
  const phoneTurn = phone.getWorldQuaternion(new THREE.Quaternion())
  const cardStart = phone.localToWorld(new THREE.Vector3(0, PHONE.h / 2, PHONE.t + 0.0225))
  const cardTurn = new THREE.Quaternion().setFromEuler(new THREE.Euler(-ROW.lean, ROW.turn, 0, 'YXZ'))
  const cardRest = Array.from({ length: CARDS }, (_, k) => new THREE.Vector3(0, SCREEN.h / 2 + 0.015, 0).applyQuaternion(cardTurn).add(new THREE.Vector3(ROW.x + k * ROW.pitch, ROW.foot, ROW.z)))
  const slab = world.keep(extrude(rounded(SCREEN.w + 0.03, SCREEN.h + 0.03, 0.045), 0.014, 0.005, 10).translate(0, 0, -0.014))
  const glassEdge = world.surface({ color: '#5f9bf5', roughness: 0.1, coat: 1 })
  const printed = world.surface({ color: '#000000', map: atlas.texture, mapMode: 'print', roughness: 0.22, coat: 0.7 })
  const fillMaterial = world.studio.surface({ color: '#000000', map: atlas.texture, mapMode: 'print', roughness: 0.22, coat: 0.7 })
  // A lit print is dimmed through its vertex colour, so the lamp does not bleach a screen's pale greys.
  const shaded = <G extends THREE.BufferGeometry>(geometry: G) => geometry.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(geometry.getAttribute('position').count * 3).fill(0.74), 3)) as G
  const cards = Array.from({ length: CARDS }, (_, k) => {
    const card = put(world.scene, new THREE.Group(), 0, 0, 0)
    card.add(new THREE.Mesh(slab, glassEdge))
    put(card, world.bare(world.mesh(shaded(atlas.plane(k === SKELETON ? skeletonPrint : screenPrints[k], SCREEN.w)), printed)), 0, 0, 0.0008).renderOrder = 3
    return card
  })
  // The skeleton card's content hangs from its top edge and fills downward over the skeleton.
  const fill = put(cards[SKELETON], world.bare(world.mesh(shaded(atlas.fit(new THREE.PlaneGeometry(SCREEN.w, SCREEN.h).translate(0, -SCREEN.h / 2, 0), screenPrints[SKELETON])), fillMaterial)), 0, SCREEN.h / 2, 0.0014)
  fill.renderOrder = 4
  const TRACK = { x0: DOCK.x + DOCK.w / 2 + 0.02, x1: ROW.x + (CARDS - 1) * ROW.pitch + 0.36, z: ROW.z + 0.2 }
  const trackX = (TRACK.x0 + TRACK.x1) / 2
  const trackLength = TRACK.x1 - TRACK.x0
  put(world.scene, world.box(trackLength, 0.018, 0.4, cobalt, 0.008), trackX, 0.009, ROW.z + 0.1)
  world.scene.add(world.mesh(mergeGeometries([
    new THREE.BoxGeometry(trackLength - 0.04, 0.03, 0.03).translate(trackX, 0.033, ROW.z - 0.045),
    new THREE.BoxGeometry(trackLength - 0.04, 0.016, 0.02).translate(trackX, 0.026, ROW.z + 0.035),
  ]), chrome))
  world.scene.add(world.bare(world.mesh(mergeGeometries(Array.from({ length: CARDS }, (_, k) => flat(atlas.plane(chevronPrint, 0.11)).translate(ROW.x + (k - 0.5) * ROW.pitch, 0.0186, TRACK.z))), whiteInk)))

  // The key, which is the credential: brass, with a paper tag that hangs level however the key turns.
  const key = put(world.scene, new THREE.Group(), 0, 0, 0)
  key.add(world.mesh(mergeGeometries([
    new THREE.TorusGeometry(0.062, 0.017, 12, 36),
    new THREE.CylinderGeometry(0.014, 0.014, 0.27, 14).rotateZ(-Math.PI / 2).translate(0.2, 0, 0),
    new THREE.CylinderGeometry(0.022, 0.022, 0.014, 16).rotateZ(-Math.PI / 2).translate(0.092, 0, 0),
    new THREE.CylinderGeometry(0.02, 0.02, 0.012, 16).rotateZ(-Math.PI / 2).translate(0.112, 0, 0),
    new THREE.BoxGeometry(0.03, 0.085, 0.016).translate(0.305, -0.05, 0),
    new THREE.BoxGeometry(0.03, 0.06, 0.016).translate(0.262, -0.038, 0),
    new THREE.SphereGeometry(0.017, 12, 8).translate(0.338, 0, 0),
  ]), brass))
  key.scale.setScalar(KEY_SCALE)
  const tag = put(key, new THREE.Group(), 0, 0, 0)
  const tagCard = put(tag, new THREE.Group(), 0.1, -0.14, 0.02)
  tagCard.rotation.z = -0.25
  tagCard.add(world.box(0.17, 0.062, 0.004, world.surface({ color: '#fbf8ef', tone: '#e9e1cd', pattern: 'paper', scale: 6, roughness: 0.85, bump: 0.2 }), 0.0015))
  put(tagCard, world.bare(world.mesh(atlas.plane(credentialPrint, 0.14), darkInk)), 0.008, 0, 0.0026)
  put(tag, world.mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.085, 6).rotateZ(0.75).translate(0.045, -0.085, 0.02), cobalt), 0, 0, 0)
  const tagTurn = new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, -0.25)
  const hang = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -Math.PI / 2)

  // The safe, which is the backend: a cobalt shell with a lit lining, an engraved plate, a status lamp, rubber
  // feet, and a door on two hinges with a knurled chrome wheel.
  const safe = stand(SAFE)
  const shell = rounded(SAFE.w, SAFE.h, 0.05)
  shell.holes.push(trace(new THREE.Path(), DOOR.w, DOOR.h, 0.02, 0, DOOR.y - SAFE.foot - SAFE.h / 2))
  put(safe, world.mesh(extrude(shell, SAFE.d, 0.016, 12), cobalt), 0, SAFE.foot + SAFE.h / 2, -SAFE.d / 2)
  put(safe, world.box(SAFE.w - 0.04, SAFE.h - 0.04, 0.03, cobalt, 0.01), 0, SAFE.foot + SAFE.h / 2, -SAFE.d / 2 + 0.02)
  put(safe, world.bare(world.mesh(new THREE.BoxGeometry(DOOR.w + 0.02, DOOR.h + 0.02, SAFE.d - 0.07), world.surface({ color: '#dfe9fb', roughness: 0.5, emissive: '#b9d1ff', glow: 0.4, side: THREE.BackSide, shadow: 0 }))), 0, DOOR.y, 0.012)
  safe.add(world.mesh(mergeGeometries([-1, 1].flatMap((sx) => [-1, 1].map((sz) => new THREE.CylinderGeometry(0.05, 0.055, SAFE.foot, 16).translate(sx * 0.26, SAFE.foot / 2, sz * 0.19)))), rubber))
  const plateY = SAFE.foot + SAFE.h - 0.11
  put(safe, world.bare(world.box(0.5, 0.12, 0.01, steel, 0.004)), -0.045, plateY, SAFE.d / 2 + 0.003)
  put(safe, world.bare(world.mesh(atlas.plane(backendPrint, 0.42), darkInk)), -0.045, plateY, SAFE.d / 2 + 0.0085)
  const lampMaterial = world.studio.surface({ color: '#0d1322', emissive: '#ffffff', glow: 1, roughness: 0.25, coat: 0.6, shadow: 0 })
  put(safe, world.bare(world.mesh(new THREE.SphereGeometry(0.024, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2), lampMaterial)), 0.275, plateY, SAFE.d / 2 + 0.002)
  const hingeX = DOOR.w / 2 + 0.03
  safe.add(world.mesh(mergeGeometries([
    new THREE.CylinderGeometry(0.017, 0.017, 0.1, 14).translate(hingeX, DOOR.y + 0.15, SAFE.d / 2 + 0.02),
    new THREE.CylinderGeometry(0.017, 0.017, 0.1, 14).translate(hingeX, DOOR.y - 0.15, SAFE.d / 2 + 0.02),
    new THREE.CylinderGeometry(0.008, 0.008, 0.08, 8).rotateX(Math.PI / 2).translate(0, 0.535 + 0.045 * KEY_SCALE, -0.07),
  ]), chrome))
  const door = put(safe, new THREE.Group(), hingeX, DOOR.y, SAFE.d / 2 + 0.004)
  const doorX = -hingeX
  put(door, world.mesh(extrude(rounded(DOOR.w + 0.06, DOOR.h + 0.06, 0.035), DOOR.t, 0.012, 10), cobalt), doorX, 0, 0)
  put(door, world.box(DOOR.w - 0.05, DOOR.h - 0.05, 0.022, steel, 0.006), doorX, 0, -0.01)
  door.add(world.bare(world.mesh(mergeGeometries([-1, 1].flatMap((sx) => [-1, 1].map((sy) => new THREE.SphereGeometry(0.014, 10, 8).scale(1, 1, 0.5).translate(doorX + sx * (DOOR.w / 2 - 0.02), sy * (DOOR.h / 2 - 0.02), DOOR.t)))), chrome)))
  const wheel = put(door, new THREE.Group(), doorX, 0, DOOR.t + 0.045)
  wheel.add(world.mesh(new THREE.TorusGeometry(0.125, 0.017, 14, 48), world.surface({ color: '#eef2f6', pattern: 'knurl', scale: 110, roughness: 0.28, metalness: 1, bump: 0.6 })))
  wheel.add(world.mesh(mergeGeometries([
    ...[0, 1, 2].map((k) => new THREE.CylinderGeometry(0.009, 0.009, 0.25, 10).rotateZ((k * Math.PI) / 3)),
    new THREE.CylinderGeometry(0.04, 0.045, 0.05, 24).rotateX(Math.PI / 2),
    new THREE.CylinderGeometry(0.02, 0.02, 0.05, 12).rotateX(Math.PI / 2).translate(0, 0, -0.035),
  ]), chrome))
  const lampGlow = glow.dot(safe.localToWorld(new THREE.Vector3(0.275, plateY, SAFE.d / 2 + 0.03)), { color: '#4d9bff', width: 1.6, alpha: 0 })

  // Each of the dock's lights has an amber glow and a blue one.
  slope.updateWorldMatrix(true, false)
  const lightGlow = Array.from({ length: LIGHTS }, (_, k) => {
    const at = slope.localToWorld(new THREE.Vector3(lightX(k), LIGHT_Y, 0.03))
    return [glow.dot(at, { color: AMBER, width: 1.25 }), glow.dot(at, { color: '#3f8cff', width: 1.25, alpha: 0 })]
  })

  // The key's trip: off the hook, across the tray in an arc, down in front of the safe, and onto the peg inside.
  safe.updateWorldMatrix(true, false)
  const safeTurn = safe.getWorldQuaternion(new THREE.Quaternion())
  const keyAt = [
    phone.localToWorld(new THREE.Vector3(HOOK.x, HOOK.y - 0.045 * KEY_SCALE, PHONE.t / 2 + 0.03)),
    new THREE.Vector3(),
    new THREE.Vector3(),
    safe.localToWorld(new THREE.Vector3(-0.02, 0.535, SAFE.d / 2 + 0.32)),
    safe.localToWorld(new THREE.Vector3(0, 0.535, -0.05)),
  ]
  keyAt[1].copy(keyAt[0]).add(new THREE.Vector3(0.3, 0.5, 0.35))
  // The arc ends moving straight into the safe, so the key does not turn a corner at its mouth.
  keyAt[2].copy(keyAt[3]).sub(keyAt[4]).normalize().multiplyScalar(0.42).add(keyAt[3]).add(new THREE.Vector3(-0.2, 0.32, 0))
  const keyTurn = [phoneTurn.clone().multiply(hang), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -0.2), safeTurn.clone().multiply(hang)]

  // What was last written for each moving part, so a frame writes only what changed.
  const drawn = new Float32Array(DRAWERS).fill(-1)
  const shone = new Float32Array(DRAWERS)
  const partArrays = drawerParts.map((part) => part.instanceMatrix.array)
  const shutAt = (k: number) => lerp(FIX.shut[0], FIX.shut[1] - SHUT_SPAN, k / (FLAWED - 1))
  const point = new THREE.Vector3()
  const pointB = new THREE.Vector3()
  const alarmed = new Float32Array(FLAWED).fill(-1)
  let lightsAt = -1
  let scanAt = NaN
  let flipAt = -1
  let sealedAt = -1
  const anchorReplay = new THREE.Vector3()
  const anchorSafe = safe.localToWorld(new THREE.Vector3(0, SAFE.foot + SAFE.h + 0.03, 0.1))
  const anchorFlow = new THREE.Vector3()
  const anchorRisks = slope.localToWorld(new THREE.Vector3(0.25, LIGHT_Y, 0.03))

  /** Slides drawer `i` to `out` world units in front of the cabinet's face. Returns whether it moved. */
  const slide = (i: number, out: number) => {
    if (Math.abs(out - drawn[i]) < 1e-5) return false
    drawn[i] = out
    for (const array of partArrays) array[i * 16 + 14] = CAB.face + out
    for (let corner = 0; corner < 4; corner++) labelPosition[i * 12 + corner * 3 + 2] = CARD_Z + out
    return true
  }

  return world.finish((state) => {
    const { frame } = state
    const journey = frame.mode === 'journey'
    const arrival = journey ? state.act('arrival') : 1
    const work = journey ? state.act('work') : HOME_WORK
    const impact = journey ? state.act('impact') : 0

    // The scanner. A front runs along the rail on each pass, and the scanner follows it between the rail's ends.
    const front1 = lerp(SCAN.left - 0.2, SCAN.right + TAIL, ramp(work, PASS_ONE[0], PASS_ONE[1]))
    const front2 = lerp(SCAN.right + 0.2, SCAN.left - TAIL, ramp(work, PASS_TWO[0], PASS_TWO[1]))
    const second = work >= FLIP[0]
    const flip = glide(work, FLIP[0], FLIP[1])
    scanner.position.x = work <= 0
      ? lerp(SCAN.left + 1.7, SCAN.left, glide(arrival, 0.25, 0.62))
      : second ? smax(smin(front2, SCAN.right, 0.2), SCAN.left, 0.2) : smin(smax(front1, SCAN.left, 0.2), SCAN.right, 0.2)
    sign.rotation.x = flip * Math.PI
    stripMaterial.uniforms.uEmissive.value.set(lerp(BLUE_LIGHT[0], AMBER_LIGHT[0], flip), lerp(BLUE_LIGHT[1], AMBER_LIGHT[1], flip), lerp(BLUE_LIGHT[2], AMBER_LIGHT[2], flip)).multiplyScalar(lerp(1.7, 1.45, flip))
    if (scanner.position.x !== scanAt || flip !== flipAt) {
      scanAt = scanner.position.x
      flipAt = flip
      point.set(scanAt, barY - 0.01 - (barLength - 0.14) / 2, SCAN.z + 0.03)
      pointB.set(scanAt, barY - 0.01 + (barLength - 0.14) / 2, SCAN.z + 0.03)
      for (let k = 0; k < 2; k++) {
        glow.move(scanGlow[k], point, pointB)
        glow.fade(scanGlow[k], k === 0 ? 1 - flip : flip * 0.5)
      }
    }

    // The drawers. With the token, every column slides out and back behind the scanner, each drawer a little
    // after the one above it, its pull lit blue. Without it, a drawer only stirs, except the flawed ones, which
    // come out and stay until the fix shuts them one by one and lights their pulls.
    let moved = false
    for (let i = 0; i < DRAWERS; i++) {
      const x = CAB.x + ((i % COLS) - (COLS - 1) / 2) * PITCH.x
      const lag = Math.floor(i / COLS) * STAGGER
      let out = 0
      let light = 0
      if (!second) {
        const d = (front1 - x) / PITCH.x - lag
        out = smoother(ramp(d, 1.4, 3.4)) * (1 - smoother(ramp(d, 4.4, 7.2)))
        light = Math.min(1, out * 4)
      } else {
        const d = (x - front2) / PITCH.x - lag
        const k = flawOf[i]
        if (k >= 0) {
          out = smoother(ramp(d, 1.4, 3.6)) * (1 - smoother(ramp(work, shutAt(k), shutAt(k) + SHUT_SPAN)))
          light = glide(work, shutAt(k) + SHUT_SPAN - 0.004, shutAt(k) + SHUT_SPAN + 0.01)
        } else {
          const stir = Math.sin(Math.PI * ramp(d, 1.2, 2.6))
          out = 0.07 * stir * stir
        }
      }
      const slid = slide(i, out * TRAVEL)
      if (slid) moved = true
      // The pull's light rides on the drawer, so it is written when the drawer moves while lit.
      if (light !== shone[i] || (slid && light > 0)) {
        shone[i] = light
        seat(beacons, i, x, drawerY(Math.floor(i / COLS)), CAB.face + out * TRAVEL, light)
      }
    }
    if (moved) {
      for (const part of drawerParts) part.instanceMatrix.needsUpdate = true
      labelAttribute.needsUpdate = true
    }
    for (let k = 0; k < FLAWED; k++) {
      const drawer = flawed[k]
      // A flawed drawer that answers without the token glows red.
      const out = second ? drawn[drawer] : 0
      if (out === alarmed[k]) continue
      alarmed[k] = out
      seat(alarms, k, drawerX(drawer % COLS), drawerY(Math.floor(drawer / COLS)), CAB.face + out, out > 0.0005 ? 1 : 0)
    }

    // The safe: the wheel spins free, the door swings open, and after the key is in it shuts and the wheel locks.
    const unlock = glide(work, FIX.unlock[0], FIX.unlock[1])
    const open = glide(work, FIX.open[0], FIX.open[1]) * (1 - glide(work, FIX.close[0], FIX.close[1]))
    const sealed = glide(work, FIX.lock[0], FIX.lock[1])
    door.rotation.y = open * DOOR.swing
    wheel.rotation.z = (sealed - unlock) * Math.PI * 1.5
    lampMaterial.uniforms.uEmissive.value.set(lerp(0.2, LIGHT.blue[0], sealed), lerp(0.22, LIGHT.blue[1], sealed), lerp(0.26, LIGHT.blue[2], sealed))
    if (sealed !== sealedAt) {
      sealedAt = sealed
      glow.fade(lampGlow, sealed)
    }

    // The key leaves its hook, turns level, crosses in an arc, turns to hang, and goes in onto the peg.
    const carry = glide(work, FIX.carry[0], FIX.carry[1])
    const along = Math.min(1, carry / 0.8)
    const back = 1 - along
    key.position.set(0, 0, 0)
      .addScaledVector(keyAt[0], back * back * back)
      .addScaledVector(keyAt[1], 3 * back * back * along)
      .addScaledVector(keyAt[2], 3 * back * along * along)
      .addScaledVector(keyAt[3], along * along * along)
    if (carry > 0.8) key.position.lerp(keyAt[4], (carry - 0.8) / 0.2)
    key.quaternion.copy(keyTurn[0]).slerp(keyTurn[1], glide(carry, 0.02, 0.26)).slerp(keyTurn[2], glide(carry, 0.48, 0.8))
    tag.quaternion.copy(key.quaternion).invert().multiply(tagTurn)
    key.visible = carry < 1 || open > 0.001

    // The phone brightens on its sign-in screen. In the last act each screen of the flow pushes onto the display,
    // then leaves as a glass card that crosses in front of the row and stands on the track.
    const wake = journey ? lerp(0.88, 1, glide(arrival, 0, 0.2)) : 1
    let covered = 0
    for (let k = CARDS - 1; k >= 0; k--) {
      const begin = CARD_AT[k]
      const shown = journey ? glide(impact, begin, begin + CARD_PUSH) : k < HOME_CARDS ? 1 : 0
      const flown = journey ? glide(impact, begin + CARD_PUSH, begin + CARD_PUSH + CARD_FLY) : k < HOME_CARDS ? 1 : 0
      const page = pages[k]
      page.mesh.visible = shown > 0.001 && covered < 1
      covered = Math.max(covered, shown)
      page.mesh.scale.x = Math.max(shown, 0.001)
      page.material.uniforms.uMapST.value.set(shown, 1, page.region.u0 * (1 - shown), 0)
      const card = cards[k]
      card.visible = flown > 0.0005
      card.position.lerpVectors(cardStart, cardRest[k], flown)
      const arc = Math.sin(Math.PI * flown)
      card.position.z += 0.3 * arc
      card.position.y += 0.04 * arc
      card.quaternion.copy(phoneTurn).slerp(cardTurn, flown)
    }
    signIn.mesh.visible = wake > 0.003 && covered < 1
    signIn.material.uniforms.uOpacity.value = wake

    // The skeleton card fills in from the top once it stands in the row.
    const filled = journey ? glide(impact, FILL[0], FILL[1]) : 1
    fill.visible = filled > 0.001
    fill.scale.y = Math.max(filled, 0.001)
    fillMaterial.uniforms.uMapST.value.set(1, filled, 0, screenPrints[SKELETON].v1 * (1 - filled))

    // The dock's twelve lights turn from amber to blue, one after another.
    const lightsNow = journey ? impact : -2
    if (lightsAt !== lightsNow) {
      lightsAt = lightsNow
      for (let k = 0; k < LIGHTS; k++) {
        const fixed = journey ? glide(impact, LIGHT_AT(k), LIGHT_AT(k) + 0.03) : k < HOME_LIGHTS ? 1 : 0
        // A light dims out of amber before it comes up blue, so it never passes through a washed-out mix.
        const amber = (1 - fixed) * (1 - fixed)
        const blue = fixed * fixed
        lights.setColorAt(k, tint.setRGB(LIGHT.amber[0] * amber + LIGHT.blue[0] * blue, LIGHT.amber[1] * amber + LIGHT.blue[1] * blue, LIGHT.amber[2] * amber + LIGHT.blue[2] * blue))
        glow.fade(lightGlow[k][0], amber)
        glow.fade(lightGlow[k][1], blue)
      }
      lights.instanceColor!.needsUpdate = true
    }

    anchorReplay.set(scanner.position.x, SIGN.y + SIGN.h / 2 + 0.02, SCAN.z)
    world.anchors.set('replay', anchorReplay)
    world.anchors.set('safe', anchorSafe)
    anchorFlow.copy(cards[SKELETON].position).y += SCREEN.h / 2
    world.anchors.set('flow', anchorFlow)
    world.anchors.set('risks', anchorRisks)
  })
}

export default scene
