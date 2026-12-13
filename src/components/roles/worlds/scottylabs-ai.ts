/**
 * The ScottyLabs AI world: Bark as a telephone exchange. A walnut switchboard holds a field of brass jacks, one per
 * tool the agent could call, with the four campus tools named. A cord patches a jack only while a question needs its
 * tool, and a gauge shows what the patching does to the input tokens. Beside it a paper tape runs through the
 * streaming guard under two counters, and a card drawer in the base holds the agent's memory.
 *
 * In a row the board rests with one tool patched. On the journey page the arrival tests the lamps, the work act
 * patches every tool and then pulls all but the chosen one while the gauge falls from 100 to 56, and the last act
 * runs the tape through the guard, rolls the test counter to 550,000, and opens the memory drawer. Every motion
 * follows the scroll, except a cord that moves when the visitor chooses another tool.
 */
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { approach, glide, lerp, mulberry32, ramp, smooth } from '../worldkit/math'
import { FONT, type Region } from '../worldkit/text'
import type { Shot } from '../worldkit/rig'
import { createWorld } from '../worldkit/world'
import type { IslandFactory } from '../types'

/** The upright leans back by this many radians around the keyshelf's rear edge. */
const TILT = 0.2
const FACE = new THREE.Matrix4().makeRotationX(-TILT).setPosition(0, 0.58, -0.3)
/** A point on the upright in world space: u across, v up the face, w out of it. */
const face = (u: number, v: number, w = 0) => new THREE.Vector3(u, v, w).applyMatrix4(FACE)
const NORMAL = new THREE.Vector3(0, 0, 1).transformDirection(FACE)
const UP = new THREE.Vector3(0, 1, 0)
const list = (p: THREE.Vector3): [number, number, number] => [p.x, p.y, p.z]

/** The jack field: six columns by three rows, on the left of the face. */
const COLS = 6
const ROWS = 3
const jackUV = (col: number, row: number): [number, number] => [-1.36 + col * 0.27, 1.36 - row * 0.38]
const TOOLS = ['maps', 'courses', 'dining', 'transit'] as const
/** The eight cords: the seat each stands in on the keyshelf, the jack it patches, and its braid. */
const CORDS: { jack: [number, number]; tool?: (typeof TOOLS)[number]; braid: [string, string] }[] = [
  { jack: [0, 1], braid: ['#6a5a4c', '#3d332b'] },
  { jack: [1, 0], tool: 'maps', braid: ['#3f7a4c', '#234a2d'] },
  { jack: [2, 0], tool: 'courses', braid: ['#c2912f', '#7d5a17'] },
  { jack: [3, 0], tool: 'dining', braid: ['#a3312a', '#641a16'] },
  { jack: [4, 0], tool: 'transit', braid: ['#35609c', '#1d3a63'] },
  { jack: [5, 1], braid: ['#6a5a4c', '#3d332b'] },
  { jack: [2, 2], braid: ['#6a5a4c', '#3d332b'] },
  { jack: [4, 2], braid: ['#6a5a4c', '#3d332b'] },
]
const SEAT_Z = 0.44
const SHELF_TOP = 0.58
const seatX = (k: number) => -1.36 + k * 0.27
/** The share of the input tokens left when only the relevant tool is patched: the 44% cut. */
const LEAN_TOKENS = 56
/** The guard's tape: the gate's u, the tape's v, and the texture offsets at the run's start and end. */
const GATE_U = 0.98
const TAPE_V = 0.56
const TAPE_RUN: [number, number] = [0.62, 0.12]
/** The offset at which the flagged block is under the gate. */
const TAPE_HIT = 0.385
const TESTS = 550000

const HOME: Shot = { at: [0.05, 1.22, 0.1], span: [4.5, 3.1], yaw: 0.5, pitch: 0.24 }
const KNOTS = [
  { t: 0, shot: HOME },
  { t: 0.62, shot: { at: [0, 1.24, 0.1], span: [3.9, 2.6], yaw: 0.3, pitch: 0.2 } },
  { t: 1.12, shot: { at: list(face(-0.62, 0.72, 0.3)), span: [2.3, 1.75], yaw: 0.36, pitch: 0.16, pool: 1.5 } },
  { t: 1.36, shot: { at: list(face(-0.6, 0.78, 0.3)), span: [2.15, 1.65], yaw: 0.3, pitch: 0.16, pool: 1.5 } },
  { t: 1.56, shot: { at: list(face(0.1, 1.0, 0.1)), span: [3.0, 1.7], yaw: -0.2, pitch: 0.12, pool: 1.8 } },
  { t: 1.9, shot: { at: list(face(0.16, 1.02, 0.1)), span: [2.85, 1.6], yaw: -0.26, pitch: 0.12, pool: 1.8 } },
  { t: 2.14, shot: { at: list(face(0.98, 0.5, 0.05)), span: [1.5, 0.95], yaw: -0.16, pitch: 0.1, pool: 1.1 } },
  { t: 2.5, shot: { at: list(face(0.98, 0.48, 0.05)), span: [1.38, 0.88], yaw: -0.08, pitch: 0.1, pool: 1.1 } },
  { t: 2.72, shot: { at: [0.98, 0.42, 0.95], span: [1.7, 1.15], yaw: 0.42, pitch: 0.62, pool: 1.3 } },
  { t: 3, shot: { at: [0.98, 0.44, 0.98], span: [1.55, 1.05], yaw: 0.34, pitch: 0.66, pool: 1.3 } },
] as const

const SCOTTIE: [number, number][] = [[0, 0], [0.14, 0], [0.16, 0.16], [0.56, 0.16], [0.58, 0], [0.72, 0], [0.74, 0.3], [0.86, 0.34], [0.98, 0.4], [1, 0.48], [0.8, 0.56], [0.8, 0.74], [0.72, 0.6], [0.66, 0.72], [0.62, 0.52], [0.2, 0.46], [0.1, 0.7], [0.04, 0.66], [0.06, 0.4]]

/** Spaced capitals centred on (x, y), the way a plate is engraved. */
function caps(g: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, tracking = 0.14, weight = 600, family: string = FONT.mono) {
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

const scene: IslandFactory = (ctx) => {
  const world = createWorld(ctx, {
    look: {
      keyFrom: [-0.45, 0.85, 0.8], key: '#ffe3bd', keyPower: 1.55,
      sky: '#8d9ab8', ground: '#7a5c3c', fillPower: 0.3,
      boxFrom: [0.9, 0.3, 0.45], box: '#b7cdff', boxPower: 0.85,
      backdrop: '#000000', fog: [10, 26], ao: [0, 0.4, 0.5], poolDim: 0.3,
    },
    home: HOME,
    knots: KNOTS,
    atlas: [2048, 1024],
  })
  const { atlas } = world
  const random = mulberry32(1900)

  const walnut = world.surface({ color: '#6a3d1c', tone: '#2e170a', pattern: 'wood', scale: 1.3, roughness: 0.4, coat: 0.4, bump: 0.5 })
  const walnutUp = world.surface({ color: '#643a1b', tone: '#2c1609', pattern: 'wood', scale: 1.3, grain: 1, roughness: 0.4, coat: 0.4, bump: 0.5 })
  const japan = world.surface({ color: '#14120f', tone: '#221e18', pattern: 'mottled', scale: 2.2, roughness: 0.32, coat: 0.55, bump: 0.12 })
  const brass = world.surface({ color: '#c0913f', pattern: 'brushed', scale: 3, roughness: 0.34, metalness: 0.8, bump: 0.12 })
  const polished = world.surface({ color: '#d2a44c', roughness: 0.16, metalness: 1 })
  const dark = world.surface({ color: '#060504', roughness: 1 })
  const ivory = world.surface({ color: '#e9dfc4', tone: '#d9cba8', pattern: 'mottled', scale: 6, roughness: 0.5, coat: 0.2 })
  const leather = world.surface({ color: '#1b1714', tone: '#0e0c0a', pattern: 'weave', scale: 70, roughness: 0.75, bump: 0.6 })
  const paper = world.surface({ color: '#e8dcb8', tone: '#cfbf93', pattern: 'paper', scale: 3, roughness: 0.85, bump: 0.3 })
  const engraved = world.surface({ color: '#000000', map: atlas.texture, mapMode: 'decal', ink: '#1a1208', roughness: 0.8, decal: true })

  // The cabinet: a plinth, the keyshelf, and the upright that leans back from it.
  const plinth = world.box(3.5, 0.5, 1.16, walnut, 0.03)
  plinth.position.set(0, 0.25, 0)
  const shelf = world.box(3.64, 0.09, 1.34, walnut, 0.03)
  shelf.position.set(0, SHELF_TOP - 0.045, 0.06)
  const inlay = world.box(3.3, 0.012, 0.72, leather, 0.004)
  inlay.position.set(0, SHELF_TOP + 0.002, 0.3)
  world.scene.add(plinth, shelf, inlay)
  const upright = new THREE.Group()
  upright.applyMatrix4(FACE)
  world.scene.add(upright)
  const on = <T extends THREE.Object3D>(object: T, u: number, v: number, w = 0) => {
    object.position.set(u, v, w)
    upright.add(object)
    return object
  }
  on(world.box(3.5, 1.9, 0.42, walnut, 0.04), 0, 0.95, -0.22)
  on(world.box(3.22, 1.68, 0.03, japan, 0.008), 0, 0.95, 0)
  on(world.box(3.5, 0.13, 0.08, walnut, 0.03), 0, 1.84, 0.01)
  on(world.box(3.5, 0.1, 0.08, walnut, 0.03), 0, 0.06, 0.01)
  for (const side of [-1, 1]) on(world.box(0.14, 1.9, 0.08, walnutUp, 0.03), side * 1.68, 0.95, 0.01)
  const SURFACE = 0.016

  // Everything printed or engraved is one mesh of quads on the face, each with its own region of the atlas.
  const prints: THREE.BufferGeometry[] = []
  const print = (region: Region, width: number, u: number, v: number, w: number) => {
    const quad = atlas.plane(region, width)
    quad.translate(u, v, w)
    prints.push(quad)
  }

  // The jack field: a flange, a bushing, and a dark bore per jack, a jewel lamp above it, and a label plate below.
  const jacks = COLS * ROWS
  const flange = world.instances(new THREE.CylinderGeometry(0.058, 0.062, 0.012, 32).rotateX(Math.PI / 2), brass, jacks)
  const bushing = world.instances(new THREE.TorusGeometry(0.037, 0.015, 12, 32), polished, jacks)
  const bore = world.instances(new THREE.CircleGeometry(0.026, 24), dark, jacks)
  const bezel = world.instances(new THREE.TorusGeometry(0.026, 0.008, 10, 28), brass, jacks)
  const jewel = world.instances(new THREE.SphereGeometry(0.022, 20, 12).scale(1, 1, 0.7), world.surface({ color: '#ffb347', roughness: 0.1, coat: 1, emissive: '#ff9a2e', glow: 2.4 }), jacks)
  const named = world.instances(new THREE.BoxGeometry(0.2, 0.056, 0.008), ivory, TOOLS.length)
  const numbered = world.instances(new THREE.BoxGeometry(0.2, 0.056, 0.008), brass, jacks - TOOLS.length)
  const pose = new THREE.Object3D()
  const tint = new THREE.Color()
  let plain = 0
  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) {
      const i = row * COLS + col
      const [u, v] = jackUV(col, row)
      const set = (mesh: THREE.InstancedMesh, index: number, dv: number, w: number) => {
        pose.position.set(u, v + dv, w)
        pose.updateMatrix()
        mesh.setMatrixAt(index, pose.matrix)
      }
      set(flange, i, 0, SURFACE + 0.006)
      set(bushing, i, 0, SURFACE + 0.014)
      set(bore, i, 0, SURFACE + 0.013)
      set(bezel, i, 0.118, SURFACE + 0.004)
      set(jewel, i, 0.118, SURFACE + 0.006)
      const tool = row === 0 && col >= 1 && col <= TOOLS.length ? TOOLS[col - 1] : null
      const text = tool ? tool.toUpperCase() : String(i + 1).padStart(2, '0')
      if (tool) set(named, col - 1, -0.112, SURFACE + 0.004)
      else set(numbered, plain++, -0.112, SURFACE + 0.004)
      const region = atlas.draw(tool ? 168 : 72, 44, (g, w, h) => {
        g.fillStyle = '#fff'
        caps(g, text, w / 2, h / 2 + 1, tool ? 22 : 24, tool ? 0.12 : 0.1, 700)
      })
      print(region, tool ? 0.168 : 0.072, u, v - 0.112, SURFACE + 0.0085)
    }
  }
  for (const mesh of [flange, bushing, bezel, named, numbered]) upright.add(mesh)
  upright.add(world.bare(bore), world.bare(jewel))

  // Engraved brass plates: the field's heading, the board's name on the top rail, and the guard's legends.
  const strip = (text: string, px: number, width: number, u: number, v: number, w: number, backing = true) => {
    const region = atlas.draw(Math.round(px * text.length * 0.82 + px * 1.6), Math.round(px * 2), (g, rw, rh) => {
      g.fillStyle = '#fff'
      caps(g, text, rw / 2, rh / 2 + px * 0.05, px)
    })
    const height = (width * region.h) / region.w
    if (backing) on(world.box(width + 0.04, height + 0.012, 0.008, brass, 0.003), u, v, w)
    print(region, width, u, v, w + 0.0045)
  }
  strip('CAMPUS TOOLS · MCP', 30, 0.86, -0.685, 1.665, SURFACE + 0.004)
  strip('BARK', 54, 0.42, 0, 1.84, 0.054)
  strip('STREAM GUARD', 30, 0.6, GATE_U, 0.86, SURFACE + 0.004)
  strip('TESTS PASSED', 24, 0.4, 0.8, 0.165, SURFACE + 0.004)
  strip('FAILURES', 24, 0.28, 1.36, 0.165, SURFACE + 0.004)

  // The gauge: a brass bezel, a printed dial, a needle on a hub, and a glass.
  const GAUGE = { u: 0.98, v: 1.3, r: 0.3 }
  const dialPrint = atlas.draw(512, 512, (g, w, h) => {
    const c = w / 2
    const mark = (percent: number, r0: number, r1: number, width: number) => {
      const a = ((-120 + 2.4 * percent) * Math.PI) / 180
      g.lineWidth = width
      g.beginPath()
      g.moveTo(c + Math.sin(a) * r0, h / 2 - Math.cos(a) * r0)
      g.lineTo(c + Math.sin(a) * r1, h / 2 - Math.cos(a) * r1)
      g.stroke()
    }
    g.strokeStyle = '#fff'
    g.fillStyle = '#fff'
    for (let p = 0; p <= 100; p += 5) mark(p, p % 25 === 0 ? 176 : 192, 214, p % 25 === 0 ? 6 : 3)
    g.lineWidth = 3
    g.beginPath()
    g.arc(c, h / 2, 214, ((-210) * Math.PI) / 180, ((30) * Math.PI) / 180)
    g.stroke()
    for (const p of [0, 25, 50, 75, 100]) {
      const a = ((-120 + 2.4 * p) * Math.PI) / 180
      caps(g, String(p), c + Math.sin(a) * 140, h / 2 - Math.cos(a) * 140, 34, 0.02, 600)
    }
    caps(g, 'INPUT TOKENS', c, h / 2 + 96, 24, 0.16)
    caps(g, '%', c, h / 2 + 138, 26, 0)
  })
  on(world.mesh(new THREE.TorusGeometry(GAUGE.r + 0.022, 0.03, 16, 64), polished), GAUGE.u, GAUGE.v, SURFACE + 0.03)
  on(world.mesh(new THREE.CylinderGeometry(GAUGE.r + 0.03, GAUGE.r + 0.04, 0.03, 64).rotateX(Math.PI / 2), brass), GAUGE.u, GAUGE.v, SURFACE + 0.012)
  on(world.mesh(new THREE.CircleGeometry(GAUGE.r, 64), world.surface({ color: '#efe4c6', tone: '#dccfa6', pattern: 'paper', scale: 2, roughness: 0.8 })), GAUGE.u, GAUGE.v, SURFACE + 0.029)
  print(dialPrint, GAUGE.r * 2, GAUGE.u, GAUGE.v, SURFACE + 0.031)
  // The red index at the lean reading.
  const index = on(world.bare(world.mesh(new THREE.CircleGeometry(0.014, 3), world.surface({ color: '#b3261e', roughness: 0.6 }))), GAUGE.u, GAUGE.v, SURFACE + 0.0325)
  const indexAngle = ((120 - 2.4 * LEAN_TOKENS) * Math.PI) / 180
  index.position.x += -Math.sin(indexAngle) * 0.262
  index.position.y += Math.cos(indexAngle) * 0.262
  index.rotation.z = indexAngle + Math.PI / 2 + Math.PI / 3
  const needle = on(new THREE.Group(), GAUGE.u, GAUGE.v, SURFACE + 0.05)
  const blade = world.box(0.014, 0.3, 0.006, world.surface({ color: '#1a1512', roughness: 0.5 }), 0.002)
  blade.position.y = 0.09
  needle.add(blade)
  on(world.mesh(new THREE.CylinderGeometry(0.03, 0.034, 0.03, 28).rotateX(Math.PI / 2), polished), GAUGE.u, GAUGE.v, SURFACE + 0.055)
  on(world.bare(world.mesh(new THREE.CircleGeometry(GAUGE.r, 48), world.surface({ color: '#dfeaf0', opacity: 0.05, roughness: 0.04, coat: 1, shadow: 0 }))), GAUGE.u, GAUGE.v, SURFACE + 0.075)

  // The guard: a paper tape from one slot to another, under a brass gate with a stamp and a lamp.
  const tapeCanvas = (clean: boolean) => {
    const canvas = document.createElement('canvas')
    canvas.width = 1024
    canvas.height = 64
    const g = canvas.getContext('2d', { willReadFrequently: true })
    if (g) {
      const holes = mulberry32(77)
      g.fillStyle = '#17120c'
      for (let x = 10; x < 1024; x += 20) {
        g.beginPath()
        g.arc(x, 32, 2.2, 0, Math.PI * 2)
        g.fill()
        for (const y of [8, 19, 45, 56]) {
          if (holes() < 0.52) {
            g.beginPath()
            g.arc(x, y, 4.2, 0, Math.PI * 2)
            g.fill()
          }
        }
      }
      // The flagged block: red on the way in, struck out once it has passed the gate.
      g.fillStyle = clean ? '#17120c' : 'rgba(190, 38, 28, 0.6)'
      g.fillRect(600, clean ? 3 : 0, 100, clean ? 58 : 64)
    }
    const texture = world.keep(new THREE.CanvasTexture(canvas))
    texture.colorSpace = THREE.SRGBColorSpace
    texture.wrapS = THREE.RepeatWrapping
    texture.anisotropy = 8
    return texture
  }
  const tapes = [false, true].map((clean, k) => {
    const material = world.studio.surface({ color: '#e8dcb8', tone: '#d3c498', pattern: 'paper', scale: 4, roughness: 0.85, map: tapeCanvas(clean), mapMode: 'colour', side: THREE.DoubleSide })
    on(world.bare(world.mesh(new THREE.PlaneGeometry(0.55, 0.1), material)), GATE_U - 0.275 + k * 0.55, TAPE_V, SURFACE + 0.03)
    return material
  })
  for (const side of [-1, 1]) {
    on(world.box(0.05, 0.16, 0.06, japan, 0.01), GATE_U + side * 0.575, TAPE_V, SURFACE + 0.02)
    on(world.box(0.012, 0.11, 0.05, dark, 0.002), GATE_U + side * 0.552, TAPE_V, SURFACE + 0.03)
  }
  on(world.box(0.15, 0.03, 0.09, brass, 0.008), GATE_U, TAPE_V + 0.075, SURFACE + 0.04)
  on(world.box(0.15, 0.03, 0.09, brass, 0.008), GATE_U, TAPE_V - 0.075, SURFACE + 0.04)
  on(world.box(0.03, 0.18, 0.02, polished, 0.006), GATE_U, TAPE_V, SURFACE + 0.09)
  const stamp = on(world.box(0.05, 0.11, 0.03, world.surface({ color: '#7a1d17', roughness: 0.5, coat: 0.3 }), 0.008), GATE_U, TAPE_V, SURFACE + 0.066)
  const gateLamp = world.studio.surface({ color: '#3ddc84', roughness: 0.1, coat: 1, emissive: '#3ddc84', glow: 1.6 })
  on(world.bare(world.mesh(new THREE.SphereGeometry(0.02, 16, 10), gateLamp)), GATE_U, TAPE_V + 0.115, SURFACE + 0.05)

  // The counters: digit tapes that slide behind a brass window, six for the tests and one for the failures.
  const digits = (() => {
    const canvas = document.createElement('canvas')
    canvas.width = 64
    canvas.height = 800
    const g = canvas.getContext('2d', { willReadFrequently: true })
    const paint = () => {
      if (!g) return
      g.fillStyle = '#f1e8cf'
      g.fillRect(0, 0, 64, 800)
      g.fillStyle = '#1a1410'
      g.font = `700 58px ${FONT.mono}`
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      for (let d = 0; d < 10; d++) g.fillText(String(d), 32, 800 - (d * 80 + 40) + 3)
    }
    paint()
    const texture = world.keep(new THREE.CanvasTexture(canvas))
    texture.colorSpace = THREE.SRGBColorSpace
    texture.wrapT = THREE.RepeatWrapping
    texture.anisotropy = 8
    document.fonts?.ready.then(() => { paint(); texture.needsUpdate = true; ctx.invalidate() }, () => undefined)
    return texture
  })()
  const drum = (u: number, v: number) => {
    const material = world.studio.surface({ color: '#f1e8cf', roughness: 0.7, map: digits, mapMode: 'colour' })
    material.uniforms.uMapST.value.set(1, 0.1, 0, 0)
    on(world.bare(world.mesh(new THREE.PlaneGeometry(0.058, 0.082), material)), u, v, SURFACE + 0.0145)
    return material
  }
  const window = (u: number, v: number, count: number) => {
    const width = count * 0.062 + 0.03
    on(world.box(width + 0.05, 0.15, 0.016, japan, 0.006), u, v, SURFACE + 0.004)
    on(world.box(width + 0.02, 0.014, 0.03, brass, 0.004), u, v + 0.05, SURFACE + 0.016)
    on(world.box(width + 0.02, 0.014, 0.03, brass, 0.004), u, v - 0.05, SURFACE + 0.016)
    for (const side of [-1, 1]) on(world.box(0.014, 0.114, 0.03, brass, 0.004), u + (side * (width + 0.006)) / 2, v, SURFACE + 0.016)
    return Array.from({ length: count }, (_, k) => drum(u + (k - (count - 1) / 2) * 0.062, v))
  }
  const testDrums = window(0.8, 0.3, 6)
  window(1.36, 0.3, 1)

  upright.add(world.bare(world.mesh(mergeGeometries(prints), engraved)))

  // The plugs and their cords. A plug stands tip up in its seat on the keyshelf with its cord below the shelf, and
  // draws the cord up through the seat as it travels to its jack.
  const SEGMENTS = 28
  const SIDES = 8
  const shell = { geometry: world.keep(new THREE.CylinderGeometry(0.027, 0.03, 0.12, 20)) }
  const sleeve = world.keep(new THREE.CylinderGeometry(0.016, 0.019, 0.05, 16))
  const tip = world.keep(new THREE.CapsuleGeometry(0.011, 0.06, 6, 12))
  const boot = world.keep(new THREE.CylinderGeometry(0.021, 0.016, 0.04, 16))
  const grommet = world.instances(new THREE.TorusGeometry(0.036, 0.011, 10, 28).rotateX(Math.PI / 2), brass, CORDS.length)
  const fibre = world.surface({ color: '#8a2a20', tone: '#5a1712', pattern: 'mottled', scale: 30, roughness: 0.55, coat: 0.25 })
  const cords = CORDS.map((spec, k) => {
    const seat = new THREE.Vector3(seatX(k), SHELF_TOP + 0.075, SEAT_Z)
    const hole = new THREE.Vector3(seatX(k), SHELF_TOP + 0.012, SEAT_Z)
    const [u, v] = jackUV(...spec.jack)
    const home = face(u, v, SURFACE + 0.13)
    const middle = seat.clone().lerp(home, 0.5).addScaledVector(NORMAL, 0.5).addScaledVector(UP, 0.12)
    pose.position.copy(hole)
    pose.rotation.set(0, 0, 0)
    pose.updateMatrix()
    grommet.setMatrixAt(k, pose.matrix)
    const plug = new THREE.Group()
    const parts: [THREE.BufferGeometry, THREE.Material, number][] = [[shell.geometry, fibre, 0], [sleeve, polished, 0.085], [tip, polished, 0.135], [boot, dark, -0.078]]
    for (const [geometry, material, y] of parts) {
      const part = new THREE.Mesh(geometry, material)
      part.position.y = y
      plug.add(part)
    }
    world.scene.add(plug)
    const geometry = world.keep(new THREE.BufferGeometry())
    const rings = SEGMENTS + 1
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(rings * (SIDES + 1) * 3), 3).setUsage(THREE.DynamicDrawUsage))
    geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(rings * (SIDES + 1) * 3), 3).setUsage(THREE.DynamicDrawUsage))
    geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(rings * (SIDES + 1) * 2), 2).setUsage(THREE.DynamicDrawUsage))
    const indices: number[] = []
    for (let i = 0; i < SEGMENTS; i++) {
      for (let j = 0; j < SIDES; j++) {
        const a = i * (SIDES + 1) + j
        const b = a + SIDES + 1
        indices.push(a, b, a + 1, b, b + 1, a + 1)
      }
    }
    geometry.setIndex(indices)
    const cord = new THREE.Mesh(geometry, world.surface({ color: spec.braid[0], tone: spec.braid[1], third: '#e2d3a4', pattern: 'braid', scale: 46, roughness: 0.8, bump: 0.9 }))
    cord.frustumCulled = false
    world.scene.add(cord)
    return { spec, seat, hole, home, middle, plug, cord, geometry, jack: spec.jack[1] * COLS + spec.jack[0], drawn: -1 }
  })
  world.scene.add(grommet)

  // Poses cord k's plug at `s` (0 seated, 1 patched) and lays its cord from the seat to the plug's back.
  const curve = new THREE.CubicBezierCurve3()
  const direction = new THREE.Vector3()
  const tangent = new THREE.Vector3()
  const previous = new THREE.Vector3()
  const side = new THREE.Vector3()
  const across = new THREE.Vector3()
  const point = new THREE.Vector3()
  const back = new THREE.Vector3()
  const last = new THREE.Vector3()
  const turn = new THREE.Quaternion()
  const inward = NORMAL.clone().negate()
  const quaternion = new THREE.Quaternion()
  const layCord = (cord: (typeof cords)[number], s: number) => {
    if (Math.abs(s - cord.drawn) < 1e-4) return
    cord.drawn = s
    const travel = glide(s, 0, 0.86)
    const pushed = smooth(ramp(s, 0.8, 1))
    const end = point.copy(cord.home).addScaledVector(NORMAL, 0.13 * (1 - pushed))
    const a = 1 - travel
    cord.plug.position.set(
      a * a * cord.seat.x + 2 * a * travel * cord.middle.x + travel * travel * end.x,
      a * a * cord.seat.y + 2 * a * travel * cord.middle.y + travel * travel * end.y,
      a * a * cord.seat.z + 2 * a * travel * cord.middle.z + travel * travel * end.z,
    )
    direction.copy(UP).lerp(inward, glide(s, 0.04, 0.62)).normalize()
    cord.plug.quaternion.copy(quaternion.setFromUnitVectors(UP, direction))
    cord.cord.visible = s > 0.02
    if (!cord.cord.visible) return
    back.copy(cord.plug.position).addScaledVector(direction, -0.096)
    const reach = back.distanceTo(cord.hole)
    curve.v0.copy(cord.hole)
    curve.v1.copy(cord.hole).addScaledVector(UP, 0.12 + reach * 0.22)
    curve.v2.copy(back).addScaledVector(direction, -(0.1 + reach * 0.28)).addScaledVector(UP, -reach * 0.3)
    curve.v3.copy(back)
    const position = cord.geometry.getAttribute('position') as THREE.BufferAttribute
    const normal = cord.geometry.getAttribute('normal') as THREE.BufferAttribute
    const uv = cord.geometry.getAttribute('uv') as THREE.BufferAttribute
    // The ring's frame is carried along the curve from one ring to the next, so the braid does not twist.
    curve.getTangent(0, previous)
    side.set(1, 0, 0).cross(previous).normalize()
    let length = 0
    last.copy(cord.hole)
    for (let i = 0; i <= SEGMENTS; i++) {
      const t = i / SEGMENTS
      curve.getPoint(t, point)
      curve.getTangent(t, tangent)
      side.applyQuaternion(turn.setFromUnitVectors(previous, tangent)).normalize()
      across.crossVectors(tangent, side)
      previous.copy(tangent)
      length += point.distanceTo(last)
      last.copy(point)
      for (let j = 0; j <= SIDES; j++) {
        const angle = (j / SIDES) * Math.PI * 2
        const nx = Math.cos(angle) * side.x + Math.sin(angle) * across.x
        const ny = Math.cos(angle) * side.y + Math.sin(angle) * across.y
        const nz = Math.cos(angle) * side.z + Math.sin(angle) * across.z
        const at = i * (SIDES + 1) + j
        position.setXYZ(at, point.x + nx * 0.014, point.y + ny * 0.014, point.z + nz * 0.014)
        normal.setXYZ(at, nx, ny, nz)
        uv.setXY(at, length, j / SIDES)
      }
    }
    position.needsUpdate = true
    normal.needsUpdate = true
    uv.needsUpdate = true
  }

  // The base: a brass grille on the left, and the memory drawer on the right with its cards.
  const slats = world.instances(new THREE.BoxGeometry(0.9, 0.012, 0.02), brass, 9)
  for (let i = 0; i < 9; i++) {
    pose.position.set(-0.98, 0.12 + i * 0.033, 0.585)
    pose.rotation.set(0.5, 0, 0)
    pose.updateMatrix()
    slats.setMatrixAt(i, pose.matrix)
  }
  pose.rotation.set(0, 0, 0)
  const grilleBack = world.box(0.96, 0.34, 0.02, dark, 0.004)
  grilleBack.position.set(-0.98, 0.25, 0.575)
  world.scene.add(slats, grilleBack)
  const drawer = new THREE.Group()
  drawer.position.set(0.98, 0.27, 0)
  world.scene.add(drawer)
  const front = world.box(1.0, 0.36, 0.05, walnut, 0.02)
  front.position.z = 0.6
  const floorBoard = world.box(0.92, 0.02, 0.6, walnut, 0.004)
  floorBoard.position.set(0, -0.15, 0.3)
  drawer.add(front, floorBoard)
  for (const x of [-1, 1]) {
    const wall = world.box(0.02, 0.26, 0.6, walnut, 0.004)
    wall.position.set(x * 0.46, -0.03, 0.3)
    drawer.add(wall)
  }
  const holder = world.box(0.34, 0.1, 0.012, polished, 0.004)
  holder.position.set(0, 0.06, 0.63)
  const card = world.box(0.3, 0.07, 0.006, ivory, 0.002)
  card.position.set(0, 0.06, 0.637)
  const pull = world.mesh(new THREE.TorusGeometry(0.06, 0.014, 10, 24, Math.PI).rotateX(-Math.PI / 2).rotateY(Math.PI), polished)
  pull.position.set(0, -0.06, 0.628)
  drawer.add(holder, card, pull)
  const memoryPrint = atlas.draw(280, 64, (g, w, h) => {
    g.fillStyle = '#fff'
    caps(g, 'MEMORY', w / 2, h / 2 + 2, 34, 0.2, 600)
  })
  const memoryLabel = world.bare(world.mesh(atlas.plane(memoryPrint, 0.26), engraved))
  memoryLabel.position.set(0, 0.06, 0.6412)
  drawer.add(memoryLabel)
  // Index cards: ruled lines and a typed first line, drawn once and shared.
  const cardPrint = atlas.draw(384, 240, (g, w, h) => {
    g.strokeStyle = 'rgba(70, 110, 160, 0.9)'
    g.lineWidth = 2
    for (let y = 70; y < h - 10; y += 34) {
      g.beginPath()
      g.moveTo(14, y)
      g.lineTo(w - 14, y)
      g.stroke()
    }
    g.strokeStyle = 'rgba(190, 60, 50, 0.9)'
    g.beginPath()
    g.moveTo(14, 44)
    g.lineTo(w - 14, 44)
    g.stroke()
    g.fillStyle = 'rgba(30, 24, 18, 0.9)'
    const marks = mulberry32(31)
    for (let row = 0; row < 3; row++) {
      let x = 20
      while (x < w - 80 - row * 50) {
        const word = 16 + marks() * 46
        g.fillRect(x, 84 + row * 34 - 15, word, 7)
        x += word + 12
      }
    }
  })
  const cardFace = world.surface({ color: '#000000', map: atlas.texture, mapMode: 'print', roughness: 0.8, decal: true })
  const CARDS = 14
  const stack = world.instances(new THREE.BoxGeometry(0.76, 0.24, 0.006), paper, CARDS)
  for (let i = 0; i < CARDS; i++) {
    pose.position.set((random() - 0.5) * 0.03, -0.02 + random() * 0.012, 0.08 + i * 0.036)
    pose.rotation.set(-0.12 - random() * 0.1, 0, (random() - 0.5) * 0.03)
    pose.updateMatrix()
    stack.setMatrixAt(i, pose.matrix)
    stack.setColorAt(i, tint.setScalar(0.9 + random() * 0.1))
  }
  pose.rotation.set(0, 0, 0)
  drawer.add(stack)
  const recalled = new THREE.Group()
  recalled.position.set(0, -0.02, 0.34)
  const recalledCard = world.box(0.76, 0.24, 0.006, paper, 0.002)
  const recalledFace = world.bare(world.mesh(atlas.plane(cardPrint, 0.74), cardFace))
  recalledFace.position.z = 0.0035
  const tab = world.box(0.12, 0.05, 0.006, world.surface({ color: '#3f7a4c', roughness: 0.7 }), 0.002)
  tab.position.set(-0.26, 0.14, 0)
  recalled.add(recalledCard, recalledFace, tab)
  drawer.add(recalled)

  // The Scottie on the cabinet's top, cast in brass.
  const profile = new THREE.Shape(SCOTTIE.map(([x, y]) => new THREE.Vector2(x, y)))
  const scottie = world.mesh(new THREE.ExtrudeGeometry(profile, { depth: 0.1, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 3 }).translate(-0.5, 0, -0.05).scale(0.34, 0.34, 0.34), world.surface({ color: '#d6a94f', roughness: 0.24, metalness: 0.85 }))
  scottie.position.copy(face(-1.25, 1.915, -0.2))
  scottie.rotation.y = 0.35
  const stand = world.box(0.42, 0.03, 0.14, walnut, 0.01)
  stand.position.copy(face(-1.25, 1.905, -0.2))
  stand.rotation.y = 0.35
  world.scene.add(scottie, stand)

  // State the visitor changes: the tool the question needs, eased per cord.
  let chosen: (typeof TOOLS)[number] = 'maps'
  const selected: number[] = cords.map((cord) => (cord.spec.tool === chosen ? 1 : 0))
  const lampLevel = new Float32Array(jacks).fill(-1)
  const anchorTool = new THREE.Vector3()
  const anchorGuard = face(GATE_U, TAPE_V + 0.13, SURFACE + 0.06)
  const anchorMemory = new THREE.Vector3()
  const green = new THREE.Color('#3ddc84')
  const red = new THREE.Color('#ff4a3d')

  return world.finish((state) => {
    const { frame } = state
    const journey = frame.mode === 'journey'
    const arrival = state.act('arrival')
    const work = state.act('work')
    const impact = state.act('impact')

    // Cords: the chosen tool's stays patched. In the work act the others patch in and are pulled again.
    let extra = 0
    const patched = new Array<number>(cords.length)
    cords.forEach((cord, k) => {
      const goal = cord.spec.tool === chosen ? 1 : 0
      selected[k] = approach(selected[k], goal, frame.dt, 0.16)
      if (selected[k] !== goal) state.busy = true
      const naive = journey ? glide(work, 0.05 + k * 0.028, 0.22 + k * 0.028) * (1 - glide(work, 0.5 + k * 0.026, 0.66 + k * 0.026)) : 0
      const s = Math.max(selected[k], naive)
      patched[k] = s
      extra += (1 - selected[k]) * naive
      layCord(cord, s)
      if (cord.spec.tool === chosen) anchorTool.copy(cord.home).addScaledVector(NORMAL, -0.1).addScaledVector(UP, 0.12)
    })

    // Lamps: lit over a patched jack, and swept once across the field as the journey arrives.
    const sweep = journey ? ramp(arrival, 0.12, 0.5) * (jacks + 2) - 1 : -9
    let lampsChanged = false
    for (let i = 0; i < jacks; i++) {
      let level = Math.max(0, 1 - Math.abs(sweep - i))
      cords.forEach((cord, k) => { if (cord.jack === i) level = Math.max(level, ramp(patched[k], 0.93, 1)) })
      if (Math.abs(level - lampLevel[i]) < 1e-3) continue
      lampLevel[i] = level
      jewel.setColorAt(i, tint.setScalar(0.07 + 0.93 * level))
      lampsChanged = true
    }
    if (lampsChanged && jewel.instanceColor) jewel.instanceColor.needsUpdate = true

    // The gauge reads the share of the tool definitions in the prompt.
    const tokens = LEAN_TOKENS + ((100 - LEAN_TOKENS) * extra) / (cords.length - 1)
    needle.rotation.z = ((120 - 2.4 * tokens) * Math.PI) / 180

    // The guard: the tape runs, the stamp falls on the flagged block, and the tests counter rolls.
    const run = journey ? glide(impact, 0.05, 0.52) : 0
    const offset = lerp(TAPE_RUN[0], TAPE_RUN[1], run)
    tapes[0].uniforms.uMapST.value.set(0.25, 1, offset, 0)
    tapes[1].uniforms.uMapST.value.set(0.25, 1, offset + 0.25, 0)
    const hit = smooth(1 - Math.abs(offset - TAPE_HIT) / 0.06)
    stamp.position.z = SURFACE + 0.066 - 0.028 * hit
    gateLamp.uniforms.uEmissive.value.copy(tint.copy(green).lerp(red, hit)).multiplyScalar(1.6)
    gateLamp.uniforms.uBase.value.copy(tint.copy(green).lerp(red, hit))
    const tests = journey ? TESTS * run : TESTS
    testDrums.forEach((material, k) => {
      const place = testDrums.length - 1 - k
      material.uniforms.uMapST.value.w = ((tests / Math.pow(10, place)) % 10) / 10
    })

    // The memory drawer slides out and one card is recalled.
    const open = journey ? glide(impact, 0.58, 0.8) : 0
    drawer.position.z = 0.56 * open
    const lift = journey ? glide(impact, 0.78, 0.96) : 0
    recalled.position.y = -0.02 + 0.2 * lift
    recalled.rotation.x = -0.18 - 0.3 * lift
    anchorMemory.set(0.98, 0.34, 0.66 + 0.56 * open)

    world.anchors.set('tool', anchorTool)
    world.anchors.set('guard', anchorGuard)
    world.anchors.set('memory', anchorMemory)
  }, {
    command(name, value) {
      if (name === 'tool' && (TOOLS as readonly string[]).includes(value)) chosen = value as (typeof TOOLS)[number]
    },
  })
}

export default scene
