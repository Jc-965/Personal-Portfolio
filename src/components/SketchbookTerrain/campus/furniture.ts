// The things that stand on the campus besides its buildings: the Fence, Walking to the Sky, the Pausch Bridge,
// the stands of the stadium, the bridges that carry streets over the hollows, and the lamps, benches, bicycle
// racks, and tables at the places where OpenStreetMap maps them. Positions come from the dataset. The shapes are
// drawn by eye, and the small things are drawn larger than life so that a walker can find them.
import { perchOf, type Site } from '../worldLayout.ts'
import { courtAxes } from './groundwork.ts'
import { PANE } from './material.ts'
import { type Point, type Sheet, type Tone, bar, box, cover, drum, tone, walls } from './model.ts'
import type { Outline, Plan, Ribbon } from './plan.ts'

/** The coats of paint that the Fence can wear: the body, then the bands. */
export const FENCE_PAINTS: [string, string][] = [
  ['#c41230', '#ffffff'], ['#f4c430', '#1d3557'], ['#2a9d8f', '#fff3b0'], ['#6a4c93', '#ffd166'], ['#ef476f', '#fdfcdc'],
  ['#1982c4', '#ffffff'], ['#ff7f11', '#2b2d42'], ['#8ac926', '#22333b'], ['#ffffff', '#c41230'], ['#22223b', '#f2e9e4'],
]

/** How much longer and taller than life the Fence is drawn. */
const FENCE_SCALE = 1.3
const FENCE_HEIGHT = 1.15

export interface Furniture {
  /** The Fence: its middle, the direction it runs in, half its drawn length, and its vertices in the sheet. */
  fence: { x: number; y: number; z: number; ux: number; uz: number; half: number; first: number; count: number; bands: number[] }
  /** Where Walking to the Sky stands, and the middle of the Pausch Bridge with the height of its deck. */
  sky: { x: number; y: number; z: number }
  bridge: { x: number; y: number; z: number }
  /** Discs that a walker cannot pass through. */
  solid: { x: number; z: number; radius: number }[]
}

// The Fence: thick posts and three rails, under many coats of paint. Every vertex of a band is recorded, so the
// Fence can be painted again without rebuilding the sheet.
function fence(sheet: Sheet, plan: Plan, paint: number): Furniture['fence'] {
  const [x0, z0, x1, z1] = plan.outline(plan.data.fence)
  const x = (x0 + x1) / 2, z = (z0 + z1) / 2
  const length = Math.hypot(x1 - x0, z1 - z0)
  const ux = (x1 - x0) / length, uz = (z1 - z0) / length
  const half = length * FENCE_SCALE / 2
  const y = plan.ground(x, z)
  const yaw = -Math.atan2(uz, ux)
  const [body, band] = FENCE_PAINTS[paint % FENCE_PAINTS.length].map(colour => tone(colour))
  const first = sheet.position.length / 3
  const bands: number[] = []
  const posts = 7
  for (let k = 0; k < posts; k++) {
    const along = (k / (posts - 1) * 2 - 1) * half
    const px = x + ux * along, pz = z + uz * along
    box(sheet, px, plan.ground(px, pz) - .1, pz, .3, FENCE_HEIGHT + .1, .3, yaw, body)
    // A band of the second colour around the head of each post.
    const from = sheet.position.length / 3
    box(sheet, px, plan.ground(px, pz) + FENCE_HEIGHT - .22, pz, .34, .16, .34, yaw, band)
    for (let i = from; i < sheet.position.length / 3; i++) bands.push(i)
  }
  // Successive coats have built the two boards out into thick, rounded rails.
  for (const height of [.4, .86]) {
    box(sheet, x, y + height - .16, z, half * 2, .32, .24, yaw, body)
    bar(sheet, [x - ux * half, y + height + .12, z - uz * half], [x + ux * half, y + height + .12, z + uz * half], .15, body)
  }
  return { x, y, z, ux, uz, half, first, count: sheet.position.length / 3 - first, bands }
}

// Walking to the Sky: a steel pole that leans at 75 degrees, with seven figures walking up it and three more
// watching from the ground.
function walkingToTheSky(sheet: Sheet, plan: Plan) {
  const spot = plan.data.art.find(art => art.name === 'Walking to the Sky')
  if (!spot) return { x: 0, y: 0, z: 0 }
  const [x, z] = plan.spots(spot.at)
  const y = plan.ground(x, z)
  // The pole is 30 m long. It is drawn at the scale of the buildings and leans toward the north-east.
  const tall = 29.5 * 1.27 * plan.unit, reach = 7.9 * plan.unit
  const dx = Math.sin(.7), dz = -Math.cos(.7)
  const top: Point = [x + dx * reach, y + tall, z + dz * reach]
  bar(sheet, [x, y - .2, z], top, .16, tone('#c9ced3'))
  drum(sheet, x, y - .05, z, .5, .5, .1, 10, tone('#b9b4a8'))
  const length = Math.hypot(tall, reach)
  // A figure stands square to the pole, on its upper side.
  const up: Point = [-dx * tall / length, reach / length, -dz * tall / length]
  const clothes = ['#c41230', '#2f5d8a', '#e9c46a', '#3a7d5c', '#7a4e8c', '#d9772b', '#2b2d42']
  clothes.forEach((colour, k) => {
    const t = .3 + k * .1
    const foot: Point = [x + dx * reach * t, y + tall * t, z + dz * reach * t]
    const head: Point = [foot[0] + up[0] * .7, foot[1] + up[1] * .7, foot[2] + up[2] * .7]
    bar(sheet, foot, head, .2, tone(colour))
    bar(sheet, head, [head[0] + up[0] * .22, head[1] + up[1] * .22, head[2] + up[2] * .22], .17, tone('#e8c9a8'))
  })
  for (const [k, colour] of [[0, '#40688c'], [1, '#b5533c'], [2, '#5d7a4e']] as const) {
    const sx = x - dx * 1.5 + Math.cos(k * 2.1) * .8, sz = z - dz * 1.5 + Math.sin(k * 2.1) * .8
    const sy = plan.ground(sx, sz)
    box(sheet, sx, sy, sz, .22, .72, .2, k, tone(colour))
    box(sheet, sx, sy + .72, sz, .17, .2, .17, k, tone('#e8c9a8'))
  }
  return { x, y, z }
}

// The Pausch Bridge: a level deck from the Gates Center to the Purnell Center over the ravine, with panels along
// both sides that are lit in moving colours.
function pauschBridge(sheet: Sheet, plan: Plan) {
  const [x0, z0, x1, z1] = plan.outline(plan.data.bridge)
  const length = Math.hypot(x1 - x0, z1 - z0)
  const ux = (x1 - x0) / length, uz = (z1 - z0) / length
  const nx = -uz, nz = ux
  // The deck leaves the lawn of the Cut at its east end and stays level across the ravine.
  const deck = Math.max(plan.ground(x0, z0), plan.ground(x1, z1)) + .25
  const half = .85
  const concrete = tone('#d5d2c8'), panel = tone('#f1eee4')
  const corner = (along: number, across: number, y: number): Point => [x0 + ux * along + nx * across, y, z0 + uz * along + nz * across]
  sheet.quad(corner(0, -half, deck), corner(length, -half, deck), corner(length, half, deck), corner(0, half, deck), concrete)
  sheet.quad(corner(0, -half, deck - .28), corner(length, -half, deck - .28), corner(length, half, deck - .28), corner(0, half, deck - .28), tone('#a9a69c'))
  for (const side of [-half, half]) {
    sheet.quad(corner(0, side, deck - .28), corner(length, side, deck - .28), corner(length, side, deck), corner(0, side, deck), concrete)
    sheet.quad(corner(0, side, deck), corner(length, side, deck), corner(length, side, deck + .8), corner(0, side, deck + .8), panel, PANE.lights, 0, length, 0, 1)
  }
  const steel = tone('#444752')
  for (const edge of [-half, half]) {
    bar(sheet, corner(0, edge, deck + .83), corner(length, edge, deck + .83), .08, steel)
    bar(sheet, corner(0, edge, deck - .15), corner(length, edge, deck - .15), .18, steel)
    for (let k = 0; k <= 20; k++) {
      const at = k * length / 20
      bar(sheet, corner(at, edge, deck - .1), corner(at, edge, deck + .85), .045, steel)
    }
  }
  for (const share of [.28, .52, .76]) {
    const px = x0 + ux * length * share, pz = z0 + uz * length * share
    const ground = plan.ground(px, pz)
    if (deck - ground > .9) drum(sheet, px, ground - .3, pz, .22, .22, deck - ground, 6, concrete, false)
  }
  return { x: (x0 + x1) / 2, y: deck, z: (z0 + z1) / 2 }
}

// A deck for a street or a path that crosses a hollow: level between its two ends, with a kerb along each side
// and piers under the middle.
function span(sheet: Sheet, plan: Plan, ribbon: Ribbon) {
  const { line, width } = ribbon
  const last = line.length - 2
  const total = Math.hypot(line[last] - line[0], line[last + 1] - line[1])
  if (total < .6) return
  const from = plan.ground(line[0], line[1]), to = plan.ground(line[last], line[last + 1])
  const surface = tone(ribbon.rank < 0 ? '#d9cfb6' : '#8d8c8f'), kerb = tone('#cfcabd')
  let walked = 0
  for (let i = 0; i < last; i += 2) {
    const ax = line[i], az = line[i + 1], bx = line[i + 2], bz = line[i + 3]
    const length = Math.hypot(bx - ax, bz - az)
    if (length < .01) continue
    const nx = -(bz - az) / length * width / 2, nz = (bx - ax) / length * width / 2
    const ya = from + (to - from) * walked / total + .06, yb = from + (to - from) * (walked + length) / total + .06
    walked += length
    sheet.quad([ax + nx, ya, az + nz], [bx + nx, yb, bz + nz], [bx - nx, yb, bz - nz], [ax - nx, ya, az - nz], surface)
    for (const side of [1, -1]) {
      sheet.quad([ax + nx * side, ya - .3, az + nz * side], [bx + nx * side, yb - .3, bz + nz * side],
        [bx + nx * side, yb + .32, bz + nz * side], [ax + nx * side, ya + .32, az + nz * side], kerb)
    }
    const mx = (ax + bx) / 2, mz = (az + bz) / 2, drop = (ya + yb) / 2 - plan.ground(mx, mz)
    if (drop > 1.2) drum(sheet, mx, plan.ground(mx, mz) - .3, mz, .3, .3, drop, 6, kerb, false)
  }
}

// The stands of Gesling Stadium, as four long steps on the north side of the track, against the garage.
function stands(sheet: Sheet, plan: Plan) {
  const ring = plan.data.track[0] && plan.outline(plan.data.track[0])
  if (!ring) return
  // The track lies along the grid of the campus, which runs 15 degrees south of east.
  const ux = Math.cos(.262), uz = Math.sin(.262), nx = uz, nz = -ux
  let low = Infinity, high = -Infinity, north = -Infinity
  for (let i = 0; i < ring.length; i += 2) {
    const along = ring[i] * ux + ring[i + 1] * uz, out = ring[i] * nx + ring[i + 1] * nz
    low = Math.min(low, along); high = Math.max(high, along); north = Math.max(north, out)
  }
  const middle = (low + high) / 2, length = (high - low) * .52
  const seat = tone('#b7bcc4'), riser = tone('#8f2a36')
  for (let step = 0; step < 4; step++) {
    const out = north + (2.4 + step * 1.5) * plan.unit
    const x = ux * middle + nx * out, z = uz * middle + nz * out
    box(sheet, x, plan.ground(x, z) - .3, z, length, .3 + (step + 1) * .42, 1.5 * plan.unit, -.262, step % 2 ? riser : seat)
  }
}

/** The nearest point of any footpath to a point, and the direction of the path there. */
function nearestPath(paths: Ribbon[], x: number, z: number) {
  let best = Infinity, found = { x, z, ux: 1, uz: 0 }
  for (const { line } of paths) {
    for (let i = 0; i + 3 < line.length; i += 2) {
      const ex = line[i + 2] - line[i], ez = line[i + 3] - line[i + 1]
      const span = ex * ex + ez * ez || 1
      const t = Math.min(1, Math.max(0, ((x - line[i]) * ex + (z - line[i + 1]) * ez) / span))
      const px = line[i] + ex * t, pz = line[i + 1] + ez * t
      const distance = (x - px) ** 2 + (z - pz) ** 2
      if (distance < best) {
        const length = Math.sqrt(span)
        best = distance
        found = { x: px, z: pz, ux: ex / length, uz: ez / length }
      }
    }
  }
  return found
}

/**
 * Build the furniture of the campus into a sheet. `reach` is how far from the middle of the square the small
 * things are placed, and `paint` picks the Fence's coat. The small things keep clear of every site and of the
 * walk from its perch, so a visitor who arrives at a site has an open view of it.
 */
export function furnish(sheet: Sheet, plan: Plan, reach: number, paint: number, sites: Site[]): Furniture {
  const { data, storey } = plan
  const within = (x: number, z: number) => Math.max(Math.abs(x), Math.abs(z)) < reach
  const walks = sites.map(site => ({ from: perchOf(site), to: site }))
  const open = (x: number, z: number) => within(x, z) && plan.roofAt(x, z) === -Infinity && walks.every(({ from, to }) => {
    const wx = to.x - from.x, wz = to.z - from.z
    const along = Math.min(1.25, Math.max(-.6, ((x - from.x) * wx + (z - from.z) * wz) / (wx * wx + wz * wz)))
    return Math.hypot(x - from.x - wx * along, z - from.z - wz * along) > 2.2
  })
  const solid: Furniture['solid'] = []

  const painted = fence(sheet, plan, paint)
  const sky = walkingToTheSky(sheet, plan)
  const bridge = pauschBridge(sheet, plan)
  stands(sheet, plan)
  for (const ribbon of [...plan.roads, ...plan.paths]) {
    if (ribbon.bridge && ribbon.name !== 'Randy Pausch Memorial Bridge') span(sheet, plan, ribbon)
  }
  solid.push({ x: sky.x, z: sky.z, radius: .6 })
  for (let k = -3; k <= 3; k++) solid.push({ x: painted.x + painted.ux * painted.half * k / 3, z: painted.z + painted.uz * painted.half * k / 3, radius: .55 })

  // The sculpture of the Kraus Campo: a low orange platform in the outline that the dataset gives.
  if (data.campo.length) {
    const ring = plan.outline(data.campo)
    const base = plan.ground(ring[0], ring[1])
    walls(sheet, ring, base - .3, base + .24, { colour: tone('#d9662b'), kind: PANE.plain, bay: 1, storey, datum: base })
    cover(sheet, [ring], base + .24, tone('#ef8a4a'))
  }
  for (const court of data.courts) {
    const ring = plan.outline(court.ring)
    if (ring.length !== 8 || !within(ring[0], ring[1])) continue
    const point = courtAxes(ring)
    const onField = (along: number, across: number, h: number): Point => {
      const [x, z] = point(along, across)
      return [x, plan.ground(x, z) + h, z]
    }
    if (court.sport === 'tennis') {
      const a = onField(.5, -.03, .4), b = onField(.5, 1.03, .4)
      const footA = onField(.5, -.03, -.06), footB = onField(.5, 1.03, -.06)
      sheet.quad(footA, footB, b, a, tone('#424f58'))
      bar(sheet, a, b, .047, tone('#ffffff'))
      bar(sheet, footA, a, .07, tone('#343940'))
      bar(sheet, footB, b, .07, tone('#343940'))
    } else if (court.sport === 'american_football' && point(.5, .5)[0] > 0) {
      const yellow = tone('#ffbf21')
      for (const end of [0, 1]) {
        const back = end ? 1.016 : -.016
        bar(sheet, onField(back, .5, -.2), onField(back, .5, .8), .12, yellow)
        bar(sheet, onField(back, .5, .8), onField(end, .5, 1.05), .105, yellow)
        bar(sheet, onField(end, .443, 1.05), onField(end, .557, 1.05), .09, yellow)
        for (const v of [.443, .557]) bar(sheet, onField(end, v, 1.05), onField(end, v, 3.8), .078, yellow)
      }
    }
  }
  // Statues and sculptures stand on a plinth. The Scotty statue is a small black terrier.
  for (const art of data.art) {
    const [x, z] = plan.spots(art.at)
    if (art.name === 'Walking to the Sky' || !open(x, z)) continue
    const y = plan.ground(x, z)
    box(sheet, x, y - .2, z, .7, .55, .7, .3, tone('#bdb8ac'))
    if (art.name === 'Scotty Statue') {
      const dark = tone('#302c29')
      for (const dx of [-.21, .21]) for (const dz of [-.09, .09]) box(sheet, x + dx, y + .35, z + dz, .1, .2, .1, 0, dark)
      box(sheet, x, y + .48, z, .62, .3, .26, 0, dark)
      box(sheet, x + .3, y + .63, z, .26, .3, .25, 0, dark)
      box(sheet, x + .47, y + .64, z, .18, .18, .19, 0, dark)
      for (const side of [-1, 1]) drum(sheet, x + .25, y + .92, z + side * .08, .072, 0, .15, 4, dark)
      bar(sheet, [x - .28, y + .68, z], [x - .42, y + .92, z], .07, dark)
    } else if (art.name === 'Snowmen') {
      for (const [dx, tall] of [[-.5, 1.5], [.1, 1.9], [.65, 1.2]]) drum(sheet, x + dx, y + .1, z, .26, .12, tall, 7, tone('#f3f1ea'))
    } else {
      box(sheet, x, y + .35, z, .24, .95, .2, .3, tone('#5b5348'))
      box(sheet, x, y + 1.3, z, .2, .22, .2, .3, tone('#5b5348'))
    }
    solid.push({ x, z, radius: .6 })
  }

  // Lamp posts, with a lantern that glows at dusk.
  const iron = tone('#3b3f45')
  const lamps = plan.spots(data.lamps)
  for (let i = 0; i < lamps.length; i += 2) {
    const x = lamps[i], z = lamps[i + 1]
    if (!open(x, z)) continue
    const y = plan.ground(x, z)
    drum(sheet, x, y - .1, z, .06, .045, 2.2, 5, iron, false)
    box(sheet, x, y + 2.1, z, .26, .3, .26, 0, tone('#f6edc9'), PANE.lamp)
    box(sheet, x, y + 2.4, z, .33, .05, .33, 0, iron)
  }
  // A bench or a table beside a perch would fill the view from it, so they keep further off than other furniture.
  const clear = (x: number, z: number) => walks.every(({ from }) => Math.hypot(x - from.x, z - from.z) > 6)
  // Benches face the nearest footpath.
  const wood = tone('#a98660'), leg = tone('#5e4a37')
  const benches = plan.spots(data.benches)
  for (let i = 0; i < benches.length; i += 2) {
    const x = benches[i], z = benches[i + 1]
    if (!open(x, z) || !clear(x, z)) continue
    const path = nearestPath(plan.paths, x, z)
    const toward = Math.atan2(path.x - x, path.z - z)
    const y = plan.ground(x, z)
    const back = { x: -Math.sin(toward) * .2, z: -Math.cos(toward) * .2 }
    box(sheet, x, y + .34, z, 1.3, .08, .42, toward, wood)
    box(sheet, x + back.x, y + .42, z + back.z, 1.3, .44, .07, toward, wood)
    for (const side of [-.45, .45]) {
      box(sheet, x + Math.cos(toward) * side, y - .18, z - Math.sin(toward) * side, .08, .52, .32, toward, leg)
    }
  }
  // Bicycle racks: two hoops side by side.
  const steel = tone('#8f979f')
  const racks = plan.spots(data.racks)
  for (let i = 0; i < racks.length; i += 2) {
    const x = racks[i], z = racks[i + 1]
    if (!open(x, z)) continue
    const y = plan.ground(x, z)
    for (const dx of [-.3, .3]) {
      bar(sheet, [x + dx, y - .1, z - .3], [x + dx, y + .6, z - .3], .06, steel)
      bar(sheet, [x + dx, y - .1, z + .3], [x + dx, y + .6, z + .3], .06, steel)
      bar(sheet, [x + dx, y + .6, z - .33], [x + dx, y + .6, z + .33], .06, steel)
    }
  }
  // Picnic tables.
  const tables = plan.spots(data.tables)
  for (let i = 0; i < tables.length; i += 2) {
    const x = tables[i], z = tables[i + 1]
    if (!open(x, z) || !clear(x, z)) continue
    const y = plan.ground(x, z), turn = -.262
    box(sheet, x, y + .55, z, 1.3, .07, .6, turn, wood)
    box(sheet, x, y - .1, z, .1, .65, .5, turn, leg)
    for (const side of [-.55, .55]) box(sheet, x + Math.sin(turn) * side, y + .28, z + Math.cos(turn) * side, 1.3, .06, .22, turn, wood)
  }
  // Emergency phones: a blue post with a light on top.
  const phones = plan.spots(data.phones)
  for (let i = 0; i < phones.length; i += 2) {
    const x = phones[i], z = phones[i + 1]
    if (!open(x, z)) continue
    const y = plan.ground(x, z)
    box(sheet, x, y - .1, z, .24, 2.1, .24, 0, tone('#2456a6'))
    box(sheet, x, y + 2, z, .18, .2, .18, 0, tone('#a9c8ff'), PANE.lamp)
  }
  // Flagpoles and bus stop signs.
  const flags = plan.spots(data.flags)
  for (let i = 0; i < flags.length; i += 2) {
    const x = flags[i], z = flags[i + 1]
    if (!open(x, z)) continue
    const y = plan.ground(x, z)
    drum(sheet, x, y - .1, z, .06, .04, 6.6, 5, tone('#d9dcdf'), false)
    const flag = (k: number, h: number): Point => [x + k * .25, y + h - k * .025, z + .18 * Math.sin(k * 1.3)]
    for (let k = 0; k < 6; k++) {
      sheet.quad(flag(k, 5.4), flag(k + 1, 5.4), flag(k + 1, 6.35), flag(k, 6.35), tone('#c41230'), PANE.tartan, k / 6, (k + 1) / 6, 0, 1)
    }
  }
  const stops = plan.spots(data.stops)
  for (let i = 0; i < stops.length; i += 2) {
    const x = stops[i], z = stops[i + 1]
    if (!open(x, z)) continue
    const y = plan.ground(x, z)
    drum(sheet, x, y - .1, z, .05, .05, 2.2, 5, steel, false)
    box(sheet, x, y + 1.7, z, .46, .46, .05, .4, tone('#1f5fae'))
  }
  // Retaining walls, where the dataset maps them.
  for (const wall of data.walls) {
    const line = plan.outline(wall)
    for (let i = 0; i + 3 < line.length; i += 2) {
      if (!within(line[i], line[i + 1])) continue
      const a: Outline = [line[i], line[i + 1], line[i + 2], line[i + 3]]
      const ya = plan.ground(a[0], a[1]), yb = plan.ground(a[2], a[3])
      sheet.quad([a[0], ya - .3, a[1]], [a[2], yb - .3, a[3]], [a[2], yb + .5, a[3]], [a[0], ya + .5, a[1]], tone('#bdb6a6'))
    }
  }
  return { fence: painted, sky, bridge, solid }
}

/** Repaint the Fence in a sheet's finished tone attribute. `tones` is the attribute's array. */
export function paintFence(tones: Float32Array | number[], fenceAt: Furniture['fence'], paint: number) {
  const [body, band] = FENCE_PAINTS[paint % FENCE_PAINTS.length].map(colour => tone(colour)) as [Tone, Tone]
  const banded = new Set(fenceAt.bands)
  for (let i = fenceAt.first; i < fenceAt.first + fenceAt.count; i++) {
    const colour = banded.has(i) ? band : body
    tones[i * 3] = colour[0]; tones[i * 3 + 1] = colour[1]; tones[i * 3 + 2] = colour[2]
  }
}
