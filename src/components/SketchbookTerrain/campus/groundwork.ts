// The surfaces laid on the land: streets, parking lots, footpaths, plazas, the tennis courts, the running track,
// and the football field. Each is a thin sheet of triangles that follows the ground a little above it. They are
// added from the bottom layer to the top, and the material leaves the depth buffer alone, so a path that crosses
// a street is drawn over it without the two fighting for the same depth.
import * as THREE from 'three'
import { PANE } from './material.ts'
import { type Sheet, type Tone, inset, tone } from './model.ts'
import { oriented, type Outline, type Plan, type Ribbon } from './plan.ts'

/** How far above the ground a surface lies. */
const LIFT = .05
/** The longest edge of a triangle of a draped surface. Shorter edges follow the ground more closely. */
const GRAIN = 1.5

type Height = (x: number, z: number) => number

/** A strip of the given width along a line, with mitred corners, draped over the ground. */
function strip(sheet: Sheet, line: Outline, width: number, colour: Tone, height: Height, keep: (x: number, z: number) => boolean,
  kind = 0, period = 1) {
  const count = line.length / 2
  if (count < 2) return
  // The left edge of the strip at every point of the line: half the width along the mitre of the two segments.
  const side: number[] = []
  for (let i = 0; i < count; i++) {
    const a = Math.max(0, i - 1), b = Math.min(count - 1, i + 1)
    let ax = line[i * 2] - line[a * 2], az = line[i * 2 + 1] - line[a * 2 + 1]
    let bx = line[b * 2] - line[i * 2], bz = line[b * 2 + 1] - line[i * 2 + 1]
    const al = Math.hypot(ax, az), bl = Math.hypot(bx, bz)
    if (al > 0) { ax /= al; az /= al }
    if (bl > 0) { bx /= bl; bz /= bl }
    if (!al) { ax = bx; az = bz }
    if (!bl) { bx = ax; bz = az }
    const scale = width / 2 / Math.max(.5, 1 + ax * bx + az * bz)
    side.push(-(az + bz) * scale, (ax + bx) * scale)
  }
  const bands = Math.max(1, Math.ceil(width / GRAIN))
  let walked = 0
  for (let i = 0; i + 1 < count; i++) {
    const x0 = line[i * 2], z0 = line[i * 2 + 1], x1 = line[i * 2 + 2], z1 = line[i * 2 + 3]
    const length = Math.hypot(x1 - x0, z1 - z0)
    if (length < 1e-4) continue
    if (!keep(x0, z0) && !keep(x1, z1)) { walked += length; continue }
    const steps = Math.max(1, Math.ceil(length / GRAIN))
    // The next strip of quads reuses the previous cross-section, including its sampled heights.
    const stride = bands + 1
    for (let k = 0; k <= steps; k++) {
      const t = k / steps, u = (walked + length * t) / period
      for (let band = 0; band <= bands; band++) {
        const v = band / bands, sideOffset = v * 2 - 1
        const x = x0 + (x1 - x0) * t + (side[i * 2] + (side[i * 2 + 2] - side[i * 2]) * t) * sideOffset
        const z = z0 + (z1 - z0) * t + (side[i * 2 + 1] + (side[i * 2 + 3] - side[i * 2 + 1]) * t) * sideOffset
        const c = sheet.corner([x, height(x, z) + LIFT, z], colour, u, v, kind)
        if (k && band) sheet.face(c - stride - 1, c - 1, c, c - stride)
      }
    }
    walked += length
  }
}

/** A filled shape with holes, cut into triangles small enough to follow the ground. */
function fill(sheet: Sheet, rings: Outline[], colour: Tone, height: Height, keep: (x: number, z: number) => boolean,
  kind = 0, across?: (x: number, z: number) => number) {
  const points = (ring: Outline) => {
    const list: THREE.Vector2[] = []
    for (let i = 0; i < ring.length; i += 2) list.push(new THREE.Vector2(ring[i], ring[i + 1]))
    return list
  }
  const [edge] = rings
  if (edge.length < 6 || !edge.some((x, i) => i % 2 === 0 && keep(x, edge[i + 1]))) return
  const all = rings.flat()
  const corner = (x: number, z: number) => sheet.corner([x, height(x, z) + LIFT, z], colour, across ? across(x, z) : 0, 0, kind)
  // Broad, flat stretches of pavement can span several terrain cells. Keep the finer
  // tessellation on a slope break where a chord could dip under the terrain.
  const follows = (ax: number, az: number, bx: number, bz: number, cx: number, cz: number) => {
    const a = height(ax, az), b = height(bx, bz), c = height(cx, cz)
    return Math.abs(height((ax + bx) / 2, (az + bz) / 2) - (a + b) / 2) < .022
      && Math.abs(height((bx + cx) / 2, (bz + cz) / 2) - (b + c) / 2) < .022
      && Math.abs(height((cx + ax) / 2, (cz + az) / 2) - (c + a) / 2) < .022
      && Math.abs(height((ax + bx + cx) / 3, (az + bz + cz) / 3) - (a + b + c) / 3) < .022
  }
  const place = (ax: number, az: number, bx: number, bz: number, cx: number, cz: number, depth: number) => {
    const ab = (bx - ax) ** 2 + (bz - az) ** 2
    const bc = (cx - bx) ** 2 + (cz - bz) ** 2
    const ca = (ax - cx) ** 2 + (az - cz) ** 2
    const longest = Math.max(ab, bc, ca)
    if (longest <= (GRAIN * 1.6) ** 2 || depth > 9 || (longest < 25 && follows(ax, az, bx, bz, cx, cz))) {
      sheet.indices.push(corner(ax, az), corner(bx, bz), corner(cx, cz))
    } else if (longest === ab) {
      const mx = (ax + bx) / 2, mz = (az + bz) / 2
      place(ax, az, mx, mz, cx, cz, depth + 1); place(mx, mz, bx, bz, cx, cz, depth + 1)
    } else if (longest === bc) {
      const mx = (bx + cx) / 2, mz = (bz + cz) / 2
      place(ax, az, bx, bz, mx, mz, depth + 1); place(ax, az, mx, mz, cx, cz, depth + 1)
    } else {
      const mx = (cx + ax) / 2, mz = (cz + az) / 2
      place(ax, az, bx, bz, mx, mz, depth + 1); place(mx, mz, bx, bz, cx, cz, depth + 1)
    }
  }
  for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(points(rings[0]), rings.slice(1).map(points))) {
    place(all[a * 2], all[a * 2 + 1], all[b * 2], all[b * 2 + 1], all[c * 2], all[c * 2 + 1], 0)
  }
}

const closed = (ring: Outline) => [...ring, ring[0], ring[1]]

const STREET = ['#a5a3a0', '#959499', '#8c8b90', '#858489']

/**
 * Lay every surface within `reach` of the middle of the square. `height` is the baked ground, which the surfaces
 * must match exactly, so it is the drawn terrain and not the elevation data behind it. With `snowy`, the playing
 * fields are left to the snow, and the streets, paths, courts, and track stay clear.
 */
export function layGround(sheet: Sheet, plan: Plan, height: Height, reach: number, snowy: boolean) {
  const { data, unit } = plan
  const keep = (x: number, z: number) => Math.max(Math.abs(x), Math.abs(z)) < reach
  const line = (ribbon: Ribbon, colour: string, kind = 0, period = 1, width = ribbon.width) =>
    strip(sheet, ribbon.line, width, tone(colour), height, keep, kind, period)

  for (const ring of data.parking) fill(sheet, [plan.outline(ring)], tone('#abaaa7'), height, keep)
  for (const ring of data.water) fill(sheet, [plan.outline(ring)], tone('#6aa3b8'), height, keep)
  // The railway in the hollow, drawn as a dark bed with sleepers.
  for (const rail of data.rail) strip(sheet, plan.outline(rail), 3 * unit, tone('#6a645c'), height, keep, PANE.stripes, .5)
  const streets = plan.roads.filter(road => !road.bridge)
  for (let rank = 0; rank <= 3; rank++) for (const road of streets) if (road.rank === rank) line(road, STREET[rank])
  // A dashed centre line on the avenues and the main streets.
  for (const road of streets) if (road.rank >= 2) line(road, '#ecd476', PANE.dashes, 1.6, .09)
  for (const ring of data.plazas) fill(sheet, [plan.outline(ring)], tone('#ddd2b9'), height, keep)
  for (const path of plan.paths) {
    if (path.bridge) continue
    if (path.steps) line(path, '#d3c8ae', PANE.stripes, .3)
    else line(path, '#e3d8bf')
  }

  const paint = (line: Outline) => strip(sheet, line, .055, tone('#faf8e7'), height, keep)
  for (const court of data.courts) {
    const ring = oriented(plan.outline(court.ring))
    if (court.sport === 'basketball' || court.sport === 'pickleball') {
      fill(sheet, [ring], tone(court.sport === 'basketball' ? '#9a9da3' : '#5f9366'), height, keep)
      strip(sheet, closed(ring), .07, tone('#f6f6f0'), height, keep)
    } else if (court.sport === 'tennis') {
      // A green pad under each blue court, and the court's white outline.
      const pad = inset(ring, -1.2 * unit)
      if (pad) fill(sheet, [pad], tone('#5f9366'), height, keep)
      fill(sheet, [ring], tone('#346ca1'), height, keep)
      paint(closed(ring))
      if (ring.length === 8) {
        const point = courtAxes(ring)
        // Singles alleys, the two service lines and the centre service line.
        for (const across of [.125, .875]) paint([...point(0, across), ...point(1, across)])
        for (const along of [.231, .769]) paint([...point(along, .125), ...point(along, .875)])
        paint([...point(.231, .5), ...point(.769, .5)])
      }
    } else if (snowy) {
      strip(sheet, closed(ring), .09, tone('#c9d3da'), height, keep)
    } else if (court.sport === 'american_football' && ring.length === 8) {
      field(sheet, ring, height, keep)
    } else {
      fill(sheet, [ring], tone('#77b35a'), height, keep)
      strip(sheet, closed(ring), .09, tone('#f6f6f0'), height, keep)
    }
  }
  if (data.track.length > 1) {
    const track = data.track.map(plan.outline)
    fill(sheet, track, tone('#ae4e3c'), height, keep)
    const inner = oriented(track[1])
    for (let lane = 0; lane <= 8; lane++) {
      const line = inset(inner, -lane * .99 * unit)
      if (line) strip(sheet, closed(line), .034, tone('#ead9bf'), height, keep)
    }
  }
}

/** Coordinates from one end line to the other and across, using the actual four surveyed corners. */
export function courtAxes(ring: Outline) {
  const longFirst = Math.hypot(ring[2] - ring[0], ring[3] - ring[1]) > Math.hypot(ring[4] - ring[2], ring[5] - ring[3])
  // Corners in order around the field, starting so that a to b is a long side.
  const order = longFirst ? [0, 2, 4, 6] : [2, 4, 6, 0]
  const [ax, az, bx, bz, cx, cz, dx, dz] = order.flatMap(i => [ring[i], ring[i + 1]])
  return (u: number, v: number): [number, number] => [
    (ax + (bx - ax) * u) * (1 - v) + (dx + (cx - dx) * u) * v,
    (az + (bz - az) * u) * (1 - v) + (dz + (cz - dz) * u) * v,
  ]
}

// A football field, including both ten-yard end zones.
function field(sheet: Sheet, ring: Outline, height: Height, keep: (x: number, z: number) => boolean) {
  const point = courtAxes(ring)
  const [ax, az] = point(0, 0), [bx, bz] = point(1, 0)
  const length = Math.hypot(bx - ax, bz - az)
  const ux = (bx - ax) / length, uz = (bz - az) / length
  // A field is 120 yards long with its end zones, which is twelve bands of ten yards.
  const along = (x: number, z: number) => ((x - ax) * ux + (z - az) * uz) / length * 12
  fill(sheet, [ring], tone('#5fa052'), height, keep, PANE.stripes, along)
  const paint = tone('#fffbea')
  for (const start of [0, 11 / 12]) {
    const end = start + 1 / 12
    fill(sheet, [[...point(start, 0), ...point(end, 0), ...point(end, 1), ...point(start, 1)]], tone('#a3243a'), height, keep)
  }
  for (let yard = 10; yard <= 110; yard += 5) {
    const u = yard / 120
    strip(sheet, [...point(u, 0), ...point(u, 1)], yard % 10 ? .055 : .085, paint, height, keep)
  }
  for (const v of [.37, .63]) {
    const from = point(1 / 12, v), to = point(11 / 12, v)
    strip(sheet, [...from, ...to], .18, paint, height, keep, PANE.dashes, length / 120)
  }
  strip(sheet, closed(ring), .1, paint, height, keep)
}
