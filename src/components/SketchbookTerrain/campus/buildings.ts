// Every building of the campus and of the streets around it, raised from its footprint. The footprint, the
// number of storeys, and the position come from the dataset. The material of each building is a choice made here,
// and the best known buildings get parts of their own on top of the raised footprint.
import { PANE } from './material.ts'
import { type Level, type Point, type Sheet, type Tone, bar, box, cover, drum, halfWidth, hipRoof, inset, tone, walls } from './model.ts'
import type { Block, Plan } from './plan.ts'

interface Look {
  wall: string
  roof: string
  /** The window pattern and the width of one bay in metres. */
  kind: number
  bay: number
  /** A hipped roof: its rise in storeys. Without it the roof is flat behind a parapet. */
  hip?: number
  /** The eaves and the window rows follow the ground under the wall, for a hall built down a slope. */
  sloping?: boolean
}

// The materials. Buff brick under green copper is the campus of Henry Hornbostel: Hamerschlag, Baker, Porter,
// Doherty, Margaret Morrison, and the College of Fine Arts.
const LOOKS = {
  hornbostel: { wall: '#d4ae74', roof: '#437969', kind: PANE.tall, bay: 4.2, hip: .74 },
  concrete: { wall: '#c3beb2', roof: '#a9a69d', kind: PANE.deep, bay: 4.2 },
  zinc: { wall: '#34343f', roof: '#67865b', kind: PANE.punched, bay: 3.2 },
  glass: { wall: '#e1e6e6', roof: '#b9bcb8', kind: PANE.curtain, bay: 3.4 },
  aluminium: { wall: '#d6dadd', roof: '#c3c6c8', kind: PANE.fins, bay: 4 },
  arcaded: { wall: '#b39c83', roof: '#536962', kind: PANE.arcade, bay: 4.4, hip: .62 },
  modern: { wall: '#d3ba8b', roof: '#b3ada0', kind: PANE.ribbon, bay: 4 },
  brick: { wall: '#b9795a', roof: '#9c958a', kind: PANE.tall, bay: 3.6 },
  hall: { wall: '#d6c090', roof: '#6c707b', kind: PANE.house, bay: 3.4, hip: .8 },
  house: { wall: '#c58f66', roof: '#5f6470', kind: PANE.house, bay: 3.2, hip: .8 },
  stone: { wall: '#d9d2c0', roof: '#a7a59d', kind: PANE.tall, bay: 5 },
  office: { wall: '#cbb99b', roof: '#aaa59b', kind: PANE.ribbon, bay: 3.8 },
  // The buildings around the campus, by the kind that OpenStreetMap gives them.
  block: { wall: '#cfc6b4', roof: '#b0aa9e', kind: PANE.ribbon, bay: 3.8 },
  home: { wall: '#d9cdb5', roof: '#77706c', kind: PANE.house, bay: 3.2, hip: .75 },
  church: { wall: '#b9b1a4', roof: '#6f6a70', kind: PANE.tall, bay: 4.4, hip: 1.3 },
  glasshouse: { wall: '#e9f1ee', roof: '#cfe3de', kind: PANE.glasshouse, bay: 2.6, hip: .9 },
  deck: { wall: '#c4c1b8', roof: '#a3a19b', kind: PANE.decks, bay: 6 },
} satisfies Record<string, Look>

// The look of each campus building by its CMUMaps code. A code that is not listed is a modern block.
const BY_CODE: Record<string, Look> = {
  HH: LOOKS.hornbostel, DH: LOOKS.hornbostel, CFA: LOOKS.hornbostel, MM: { ...LOOKS.hornbostel, wall: '#e4d5ae' }, HBH: LOOKS.hornbostel,
  EDS: LOOKS.hornbostel,
  // Baker and Porter are one long hall whose corridor runs down the slope of the Mall.
  BH: { ...LOOKS.hornbostel, sloping: true }, PH: { ...LOOKS.hornbostel, sloping: true },
  WEH: LOOKS.concrete, WH: { ...LOOKS.glass, wall: '#e3e0d8' }, CYH: { ...LOOKS.modern, wall: '#605f65' }, WQ: LOOKS.concrete,
  GHC: LOOKS.zinc,
  TEP: { ...LOOKS.glass, wall: '#ceb18a', bay: 3.1 }, SC: LOOKS.glass, TCS: LOOKS.glass, CIC: LOOKS.glass,
  HL: LOOKS.aluminium,
  CUC: LOOKS.arcaded, PCA: { ...LOOKS.hornbostel, roof: '#707c80', hip: .38 },
  MI: LOOKS.stone, POS: LOOKS.stone,
  STE: LOOKS.brick, FAF: LOOKS.brick, NVL: LOOKS.brick, FIF: LOOKS.brick, MC: LOOKS.brick, WF: LOOKS.brick,
  HIL: LOOKS.brick, CLY: LOOKS.brick, ROF: LOOKS.brick, MOR: { ...LOOKS.brick, wall: '#c79670' }, MOE: { ...LOOKS.brick, wall: '#c79670' },
  BOS: LOOKS.house, MCG: LOOKS.house, HAM: LOOKS.hall, SCO: LOOKS.hall, WEL: LOOKS.hall, HEN: LOOKS.house, MUD: LOOKS.hall,
  GQ1: LOOKS.house, GQ2: LOOKS.house, GQ3: LOOKS.house, GQ4: LOOKS.house, GQ5: LOOKS.house, GQ6: LOOKS.house,
  AH: LOOKS.house, BR: LOOKS.house, SPT: LOOKS.house, WOO: LOOKS.house, ROS1: LOOKS.house, ROS2: LOOKS.house,
  ROS3: LOOKS.house, MMA: LOOKS.house,
  UT: LOOKS.office, '3SC': LOOKS.office, INI: LOOKS.office, '4SC': LOOKS.office, FRB: LOOKS.office, CC: LOOKS.office,
  '2SC': LOOKS.office, PO: LOOKS.office,
}
const BY_KIND = [LOOKS.block, LOOKS.home, LOOKS.church, LOOKS.glasshouse, LOOKS.deck]
// Brick and render for the houses around the campus. A house takes one by its position, so a street is not one colour.
const HOME_WALLS = ['#d9cdb5', '#c58f66', '#b9795a', '#e2d6c0', '#c9b79a', '#a9806a']

const hash = (x: number, z: number) => {
  const s = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453
  return s - Math.floor(s)
}

/** The look of a block: its walls and roof, its windows, and the shape of its roof. */
export function lookOf(block: Block): Look {
  if (block.campus) return BY_CODE[block.campus.code] ?? LOOKS.modern
  const context = block.context!
  if (context.name === 'East Campus Garage') return LOOKS.deck
  if (context.name === 'Highmark Center') return LOOKS.glass
  const look = BY_KIND[context.kind] ?? LOOKS.block
  return look === LOOKS.home ? { ...look, wall: HOME_WALLS[Math.floor(hash(block.x, block.z) * HOME_WALLS.length)] } : look
}

/** Raise one block: walls on every ring, then a hipped roof where the footprint allows one and a flat roof elsewhere. */
function raise(sheet: Sheet, plan: Plan, block: Block, look: Look) {
  const { storey, unit } = plan
  const rise = block.floors * storey
  const datum: Level = look.sloping ? plan.ground : block.base
  const eave: Level = look.sloping ? (x, z) => plan.ground(x, z) + rise : block.top
  const wallTone = tone(look.wall, .94 + .1 * hash(block.z, block.x))
  const roofTone = tone(look.roof)
  const style = { colour: wallTone, kind: look.kind, bay: look.bay * unit, storey, datum }
  const [outer] = block.rings
  const hipped = look.hip !== undefined
    && hipRoof(sheet, block.rings, eave, Math.min(halfWidth(outer) * .82, 5.6 * unit), look.hip * storey, roofTone, tone(look.roof, 1.1))
  // A flat roof lies behind a low parapet.
  const lip = hipped ? 0 : .12 * storey
  const wallTop: Level = typeof eave === 'number' ? eave + lip : (x, z) => eave(x, z) + lip
  for (const ring of block.rings) walls(sheet, ring, block.base - .7, wallTop, style)
  if (!hipped) cover(sheet, block.rings, eave, roofTone)
  if (block.campus && MODELLED.includes(block.campus.code)) {
    trimHall(sheet, plan, block, look, wallTop)
  }
}

/** The middle of the wall that faces most nearly along (dx, dz), and that wall's direction. */
function facade(block: Block, dx: number, dz: number) {
  const ring = block.rings[0]
  let best = -Infinity, found = { x: block.x, z: block.z, ux: 1, uz: 0, length: 0 }
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const ex = ring[i] - ring[j], ez = ring[i + 1] - ring[j + 1]
    const length = Math.hypot(ex, ez)
    if (length < .5) continue
    const mx = (ring[i] + ring[j]) / 2, mz = (ring[i + 1] + ring[j + 1]) / 2
    // Prefer a wall that faces the direction, is far out along it, and is long.
    const score = (ez * dx - ex * dz) / length * 4 + ((mx - block.x) * dx + (mz - block.z) * dz) * .5 + length * .2
    if (score > best) { best = score; found = { x: mx, z: mz, ux: ex / length, uz: ez / length, length } }
  }
  // The survey often splits a single frontage into several almost collinear edges (Hunt and CFA).
  let start = -found.length / 2, end = -start
  for (let i = 0; i < ring.length; i += 2) {
    const x = ring[i] - found.x, z = ring[i + 1] - found.z
    if (Math.abs(x * found.uz - z * found.ux) > .21) continue
    const along = x * found.ux + z * found.uz
    start = Math.min(start, along); end = Math.max(end, along)
  }
  found.x += found.ux * (start + end) / 2
  found.z += found.uz * (start + end) / 2
  found.length = end - start
  return found
}

type Front = ReturnType<typeof facade>
const limestone = tone('#f1dfb9'), bronze = tone('#4c423c'), shadow = tone('#353339')
const pewter = tone('#788387'), silver = tone('#d7dcd8'), copper = tone('#407763')

// Local coordinates along a wall, up, and out toward the street. All rings turn in the same direction.
function frontage(sheet: Sheet, face: Front) {
  const { x, z, ux, uz } = face
  const yaw = -Math.atan2(uz, ux)
  const point = (along: number, y: number, out: number): Point =>
    [x + ux * along + uz * out, y, z + uz * along - ux * out]
  const piece = (along: number, y: number, out: number, w: number, h: number, d: number, colour: Tone) => {
    const [px, , pz] = point(along, y, out)
    box(sheet, px, y, pz, w, h, d, yaw, colour)
  }
  return { point, piece }
}

// Projecting caps put a bright lip and a dark soffit on the skyline. The piers and fins below them
// follow the same bay spacing as the glass, including at the corners of an irregular footprint.
function trimHall(sheet: Sheet, plan: Plan, block: Block, look: Look, top: Level) {
  const ring = block.rings[0], code = block.campus!.code
  const old = look.kind === PANE.tall || look.kind === PANE.arcade
  const cap = old ? limestone : code === 'GHC' ? pewter : silver
  const shade = old ? bronze : shadow
  const s = plan.storey
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const x = ring[j], z = ring[j + 1], dx = ring[i] - x, dz = ring[i + 1] - z
    const length = Math.hypot(dx, dz)
    if (length < .6) continue
    const ux = dx / length, uz = dz / length
    const { point, piece } = frontage(sheet, { x, z, ux, uz, length })
    const ya = typeof top === 'number' ? top : top(x, z)
    const yb = typeof top === 'number' ? top : top(x + dx, z + dz)
    const band = (offset: number, width: number, depth: number, colour: Tone) => {
      const a = ya + offset, b = yb + offset
      const l = point(0, a, depth), r = point(length, b, depth)
      const ll = point(0, a - width, depth), rr = point(length, b - width, depth)
      sheet.quad(l, r, rr, ll, colour)
      sheet.quad(point(0, a, 0), point(length, b, 0), r, l, colour)
      sheet.quad(ll, rr, point(length, b - width, 0), point(0, a - width, 0), shade)
    }
    band(.015, old ? .16 : .105, old ? .24 : .15, cap)
    if (old) band(-.2, .055, .11, cap)
    if (length < 2) continue
    const bays = Math.max(1, Math.round(length / (look.bay * plan.unit)))
    const bay = length / bays
    if (code === 'HL') {
      // Fins project in front of the windows, leaving the glazed lobby open underneath.
      for (let k = 0; k < bays * 3; k++) piece(k * bay / 3, block.base + s, .12, .075, s * 4, .32, silver)
    } else if (code === 'GHC' || code === 'TEP' || code === 'WEH') {
      const zinc = code === 'GHC'
      if (zinc) band(-5 * s, .17, .34, pewter)
      else if (code === 'WEH') {
        for (let k = 1; k < block.floors; k++) band(-k * s, .22, .16, tone('#beb29d'))
      } else {
        band(-2 * s, .15, .28, silver)
        for (let k = 0; k < bays; k += 3) piece((k + .5) * bay, block.base + s, .09, bay * .77, s * (block.floors - 1), .23, tone('#c6a476'))
      }
    } else if (old) {
      band(-s * (block.floors - 1), .11, .12, limestone)
      if (code === 'CFA') continue
      for (let k = 0; k <= bays; k += code === 'CUC' ? 1 : 3) {
        const y = ya + (yb - ya) * k / bays
        const foot = y - s * block.floors
        piece(k * bay, foot - .22, .055, .2, y - foot - .04, .19, tone(look.wall, 1.1))
        piece(k * bay, foot + s - .16, .1, .31, .14, .23, limestone)
      }
    }
  }
}

// A round-headed opening with a deep reveal, radial stonework and a projecting keystone.
function arch(sheet: Sheet, face: Front, along: number, base: number, height: number, radius: number) {
  // The masonry backing sits slightly in front of the footprint. Stay clear of both it and the door layer.
  const { point, piece } = frontage(sheet, { ...face, x: face.x + face.uz * .16, z: face.z - face.ux * .16 })
  const spring = base + height - radius, rim = radius * .2
  const p = (x: number, y: number, depth: number) => point(along + x, y, depth)
  piece(along, base, .06, radius * 2, spring - base, .06, shadow)
  for (const sign of [-1, 1]) {
    piece(along + sign * (radius + rim * .5), base, .19, rim, spring - base, .38, limestone)
    piece(along + sign * (radius + rim * .5), spring - .08, .22, rim * 1.6, .12, .45, limestone)
  }
  for (let i = 0; i < 13; i++) {
    const at = (k: number, r: number, d: number) => p(Math.cos(k * Math.PI / 13) * r, spring + Math.sin(k * Math.PI / 13) * r, d)
    const inner = (k: number) => at(k, radius, .38)
    const outer = (k: number) => at(k, radius + rim * (i === 6 ? 1.5 : 1), .38)
    sheet.tri(p(0, spring, .09), at(i, radius, .09), at(i + 1, radius, .09), shadow)
    sheet.quad(inner(i), inner(i + 1), at(i + 1, radius, .09), at(i, radius, .09), bronze)
    sheet.quad(inner(i), inner(i + 1), outer(i + 1), outer(i), i % 2 ? limestone : tone('#e2c795'))
    sheet.quad(outer(i), outer(i + 1), at(i + 1, radius + rim, 0), at(i, radius + rim, 0), limestone)
  }
  for (let k = 1; k <= 5; k++) {
    const angle = k * Math.PI / 6
    bar(sheet, p(0, spring, .115), p(Math.cos(angle) * radius, spring + Math.sin(angle) * radius, .115), .036, bronze)
  }
  piece(along, spring - .08, .13, radius * 2, .09, .12, bronze)
  piece(along, base, .12, radius * 1.42, height * .51, .05, tone('#704a34'))
  for (const side of [-1, 1]) piece(along + side * radius * .34, base + height * .24, .16, radius * .52, height * .23, .04, tone('#35505a'))
  piece(along, base + height * .51, .16, radius * 1.5, .085, .18, bronze)
  piece(along, base, .17, .045, height * .51, .06, bronze)
}

// Hamerschlag's chimney is hidden inside a fluted lantern on the axis of the Mall.
function hamerschlagTower(sheet: Sheet, plan: Plan, block: Block) {
  const front = facade(block, .966, .259)
  const { piece, point } = frontage(sheet, front)
  const [x, , z] = point(0, block.top, -13 * plan.unit)
  const s = plan.storey, r = 6.2 * plan.unit
  const brick = tone('#ceab73')
  let y = block.top
  piece(0, y, -13 * plan.unit, r * 2.48, s * .83, r * 2.48, brick)
  piece(0, y + s * .76, -13 * plan.unit, r * 2.6, s * .12, r * 2.6, limestone)
  y += s * .88
  const tier = (lower: number, upper: number, height: number, colour: Tone) => {
    drum(sheet, x, y, z, lower * r, upper * r, height * s, 20, colour)
    y += height * s
  }
  tier(.96, .96, .38, brick)
  tier(1, 1.06, .12, limestone)
  for (let k = 0; k < 14; k++) {
    const a = k * Math.PI / 7, px = x + Math.cos(a) * r * .88, pz = z + Math.sin(a) * r * .88
    drum(sheet, px, y, pz, .13, .1, 1.45 * s, 6, limestone, false)
    drum(sheet, px, y + 1.37 * s, pz, .15, .18, .09 * s, 6, limestone, false)
  }
  tier(.72, .72, 1.45, tone('#846746'))
  tier(.97, 1.04, .14, limestone)
  tier(.99, .97, .21, brick)
  tier(1.02, 1.08, .1, limestone)
  tier(1.04, .72, .4, copper)
  tier(.72, .26, .33, copper)
  tier(.24, .24, .19, bronze)
  tier(.27, .03, .35, copper)
  const grade = plan.ground(front.x, front.z)
  const w = Math.min(4.8, front.length)
  piece(0, grade - .2, .04, w, block.top - grade, .16, brick)
  piece(0, block.top - .4, .15, w + .25, .15, .48, limestone)
  for (let i = 0; i < 4; i++) piece(0, grade - .21, .46, w * .72, .28 + .08 * i, 2.1 - .33 * i, limestone)
  for (const side of [-1, 1]) {
    const edge = side * w * .39
    piece(edge, grade + 1.7, .27, .63, .07, .5, bronze)
    sheet.quad(point(edge - .26, grade + 1.74, .39), point(edge + .26, grade + 1.74, .39),
      point(edge + .26, grade + 3.48, .39), point(edge - .26, grade + 3.48, .39), tone('#be122a'), PANE.tartan, 0, 1, 0, 1)
    piece(edge, grade + 3.48, .28, .63, .07, .5, bronze)
  }
  arch(sheet, front, 0, grade + .29, Math.min(3.7, block.top - grade - 1), 1.04)
}

// Hunt Library's recessed glass lobby, projecting slab and entrance overhang.
function huntLibrary(sheet: Sheet, plan: Plan, block: Block) {
  const slab = inset(block.rings[0], -1.1 * plan.unit)
  if (!slab) return
  const colour = tone('#eceef0')
  walls(sheet, slab, block.top + .02, block.top + .28 * plan.storey, { colour, kind: PANE.plain, bay: 1, storey: plan.storey, datum: block.base })
  cover(sheet, [slab], block.top + .28 * plan.storey, colour)
  cover(sheet, [slab], block.top + .02, pewter)
  const base = inset(block.rings[0], -.06)
  if (base) walls(sheet, base, block.base - .5, block.base + plan.storey, { colour: shadow, kind: PANE.curtain, bay: 3 * plan.unit, storey: plan.storey, datum: block.base })
  const { piece } = frontage(sheet, facade(block, .26, -.97))
  piece(0, block.base + 1.42, .86, 5.1, .16, 2.1, silver)
  for (const side of [-1, 1]) piece(side * 2.28, block.base - .1, 1.62, .12, 1.6, .12, pewter)
}

function fineArts(sheet: Sheet, plan: Plan, block: Block) {
  const front = facade(block, -.966, -.259)
  const { piece } = frontage(sheet, front)
  const y = plan.ground(front.x, front.z), width = front.length * .9
  for (let k = 0; k < 5; k++) piece(0, y - .55, .66, width - k * .24, .65 + k * .085, 2.9 - .32 * k, limestone)
  const spacing = width / 6
  for (let k = -2; k <= 2; k++) {
    const along = k * spacing
    const height = block.top - y - 1.96
    piece(along, y, .035, spacing, height + .44, .12, tone('#cfad7d'))
    arch(sheet, front, along, y + .44, height, spacing * (k === 0 ? .36 : .31))
  }
  for (let k = -2.5; k <= 2.5; k++) {
    piece(k * spacing, y + .4, .18, .34, block.top - y - .71, .45, limestone)
    piece(k * spacing, block.top - .64, .22, .56, .23, .54, limestone)
  }
  piece(0, block.top - 1, .17, width, .18, .48, limestone)
}

// The fly tower over Purnell's stage, above the curved brick auditorium at the bridge landing.
function purnell(sheet: Sheet, plan: Plan, block: Block) {
  const x = plan.toX(36), z = plan.toZ(-47)
  box(sheet, x, block.top, z, 6.4, 2.76, 9.2, -.27, tone('#66727c'))
  box(sheet, x, block.top + 2.73, z, 6.65, .18, 9.5, -.27, pewter)
  for (let k = -3; k <= 3; k++) {
    box(sheet, x - Math.sin(.27) * k * 1.23, block.top, z + Math.cos(.27) * k * 1.23, 6.55, 2.7, .09, -.27, pewter)
  }
}

// Above the occupied floors the roof changes height again. Anchor each volume on the mapped
// wing it belongs to, keeping the gap between Gates and Hillman open.
function roofDetails(sheet: Sheet, plan: Plan, block: Block) {
  const wing = (east: number, north: number, width: number, depth: number, height: number, yaw: number, wall: Tone, lid: Tone) => {
    const x = plan.toX(east), z = plan.toZ(north)
    const w = width * plan.unit, d = depth * plan.unit
    if (plan.roofAt(x, z) !== block.top) return
    box(sheet, x, block.top, z, w, height, d, yaw, wall)
    box(sheet, x, block.top + height, z, w + .18, .12, d + .18, yaw, lid)
  }
  switch (block.campus!.code) {
    case 'WEH':
      wing(-184, -122, 11, 11, 1.55, -.26, tone('#b5b0a4'), silver)
      wing(-140, -134, 39, 11, .83, -.26, pewter, silver)
      wing(-106, -140, 10, 22, 1.4, -.26, tone('#b5b0a4'), silver)
      break
    case 'GHC':
      wing(-64, -60, 29, 12, .95, .17, shadow, pewter)
      wing(-36, 6, 23, 9, .79, 0, shadow, pewter)
      break
    case 'CUC':
      // Long clerestory over the spine of the building, and the broad roof of the athletic wing.
      wing(146, -32, 11, 91, 1.24, -.28, tone('#40616e'), pewter)
      wing(187, -62, 46, 69, 1.14, -.28, tone('#86786b'), tone('#757c79'))
      break
    case 'TEP':
      wing(-119, 114, 48, 13, 1.12, 0, tone('#486271'), silver)
      wing(-95, 158, 17, 36, .84, -.48, pewter, silver)
  }
}

const SPECIAL: Record<string, (sheet: Sheet, plan: Plan, block: Block) => void> = {
  HH: hamerschlagTower, PCA: purnell, HL: huntLibrary, CFA: fineArts,
  WEH: roofDetails, GHC: roofDetails, CUC: roofDetails, TEP: roofDetails,
}

/** The codes of the buildings that have parts of their own, or a look given to that building alone. */
export const MODELLED = ['HH', 'BH', 'PH', 'CFA', 'HL', 'WEH', 'GHC', 'CUC', 'TEP', 'PCA', 'DH', 'MM', 'WH']

/**
 * Raise every block within `reach` of the middle of the square. A block that belongs to a campus building with
 * parts of its own gets them after its walls.
 */
export function raiseBuildings(sheet: Sheet, plan: Plan, reach: number) {
  const seen = new Set<string>()
  for (const block of plan.blocks) {
    if (Math.max(Math.abs(block.x), Math.abs(block.z)) - block.radius > reach) continue
    raise(sheet, plan, block, lookOf(block))
    const code = block.campus?.code
    // A building in two parts gets its special parts once, on the first and larger part.
    if (code && SPECIAL[code] && !seen.has(code)) {
      seen.add(code)
      SPECIAL[code](sheet, plan, block)
    }
  }
}

/** A door at every entrance that CMUMaps lists: a dark leaf under a pale lintel, set into the nearest wall. */
export function hangDoors(sheet: Sheet, plan: Plan) {
  const leaf: Tone = tone('#4a3a30'), lintel: Tone = tone('#efe6cf')
  for (const block of plan.blocks) {
    const doors = block.campus && block.rings.length ? plan.spots(block.campus.doors) : []
    for (let d = 0; d < doors.length; d += 2) {
      // Find the wall of this block nearest the entrance.
      let best = Infinity, at = { x: 0, z: 0, ux: 1, uz: 0 }
      for (const ring of block.rings) {
        for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
          const ex = ring[i] - ring[j], ez = ring[i + 1] - ring[j + 1]
          const length = Math.hypot(ex, ez) || 1
          const along = Math.min(length, Math.max(0, ((doors[d] - ring[j]) * ex + (doors[d + 1] - ring[j + 1]) * ez) / length))
          const x = ring[j] + ex / length * along, z = ring[j + 1] + ez / length * along
          const distance = Math.hypot(doors[d] - x, doors[d + 1] - z)
          if (distance < best) { best = distance; at = { x, z, ux: ex / length, uz: ez / length } }
        }
      }
      if (best > 2.5) continue
      const yaw = -Math.atan2(at.uz, at.ux)
      const y = Math.max(block.base, plan.ground(at.x, at.z))
      box(sheet, at.x, y - .1, at.z, .62, .86 * plan.storey, .1, yaw, leaf)
      box(sheet, at.x, y + .86 * plan.storey - .1, at.z, .86, .1 * plan.storey, .14, yaw, lintel)
    }
  }
}
