// Where the campus puts its seven sites, its survey views, and its photo frames. The places are fixed points of
// the real campus, given in the dataset's metres, and only the choice of the frame toward the sun follows the seed.
//
// Headings are in degrees clockwise from north, which is -z. Heights are in world units.
import { frameView } from '../sketchbookCamera.ts'
import { sampleGrid } from '../terrainField.ts'
import { beside, perchOf, type Frame, type Site, type SiteKind, type WorldLayout } from '../worldLayout.ts'
import type { Plan } from './plan.ts'

// Arrival points in metres. Put each seat off to one side so the visitor sees the landmark first.
const SITES: { kind: SiteKind; label: string; east: number; north: number; heading: number; tilt: number }[] = [
  { kind: 'trailhead', label: 'the Fence', east: 46, north: -201, heading: 12, tilt: -4 },
  { kind: 'bench', label: 'Gates Center', east: 10, north: -109, heading: -42, tilt: 12 },
  { kind: 'bench', label: 'Hamerschlag Hall', east: -145, north: -189, heading: -74, tilt: 14 },
  { kind: 'bench', label: 'Hunt Library', east: 6, north: -233, heading: 165, tilt: 8 },
  { kind: 'bench', label: 'University Center', east: 77, north: -72, heading: 62, tilt: 6 },
  { kind: 'bench', label: 'Tepper Quad', east: -26, north: 110, heading: -72, tilt: 10 },
  { kind: 'bench', label: 'Gesling Stadium', east: 245, north: -63, heading: 100, tilt: 1 },
]

/** A camera position in the dataset's metres, its height above the ground, and where it looks. */
interface Shot { east: number; north: number; above: number; heading: number; tilt: number; distance: number }

/** The survey views. The first is the opening shot and the last is the high overview. */
const VIEWS: ({ name: string } & Shot)[] = [
  { name: 'the Cut', east: 24, north: -258, above: 14, heading: 17, tilt: -17, distance: 40 },
  { name: 'the Mall', east: 12, north: -236, above: 10, heading: -76, tilt: -10, distance: 34 },
  { name: 'Forbes Avenue', east: 214, north: 96, above: 13, heading: -104, tilt: -14, distance: 34 },
  { name: 'Gesling Stadium', east: 425, north: -96, above: 13, heading: -86, tilt: -14, distance: 34 },
  { name: 'Pausch Bridge', east: 24, north: -130, above: 9, heading: -40, tilt: -13, distance: 23 },
  { name: 'Fine Arts', east: 2, north: -213, above: 8, heading: 109, tilt: -10, distance: 25 },
  { name: 'Flagstaff Hill', east: -40, north: -452, above: 15, heading: 12, tilt: -13, distance: 36 },
]
// The photo frames. The first two look along the Mall, west toward Hamerschlag Hall and east toward the College
// of Fine Arts, and the one that faces the sun is offered first.
const SCENIC: Shot[] = [
  { east: -52, north: -206, above: 6, heading: -75, tilt: -5, distance: 30 },
  { east: -150, north: -184, above: 7, heading: 106, tilt: -6, distance: 30 },
  { east: 74, north: 22, above: 9, heading: 190, tilt: -11, distance: 29 },
  { east: -70, north: -30, above: 11, heading: 118, tilt: -13, distance: 27 },
  { east: 150, north: -214, above: 9, heading: -64, tilt: -11, distance: 28 },
]

const round = (value: number) => Math.round(value * 100) / 100

/** Lay out the campus on its baked grid. `sun` is the unit vector toward the sun. */
export function campusLayout(plan: Plan, grid: Float32Array, sun: readonly [number, number, number]): WorldLayout {
  const sites: Site[] = SITES.map(({ kind, label, east, north, heading, tilt }) => {
    const approach = kind === 'trailhead' ? [1.4, 6.4] as const : [1.6, 3.8] as const
    const site = { kind, label, x: plan.toX(east), z: plan.toZ(north), y: 0, heading, tilt, approach }
    const { x, z } = beside(site, approach[0], approach[1])
    return { ...site, x: round(x), y: round(sampleGrid(grid, x, z)), z: round(z) }
  })

  // A camera stands a set height over the ground or the roof under it, and it is raised until its line of sight
  // clears every roof on the way to its target.
  const surface = (x: number, z: number) => Math.max(plan.ground(x, z), plan.roofAt(x, z))
  const frame = (shot: Shot): Frame => {
    const x = round(plan.toX(shot.east)), z = round(plan.toZ(shot.north))
    const base = frameView(x, round(surface(x, z) + shot.above), z, shot.heading, shot.tilt, shot.distance)
    let lift = 0
    for (let k = 0; k <= 16; k++) {
      const t = k / 16
      const top = surface(base.pos[0] + (base.look[0] - base.pos[0]) * t, base.pos[2] + (base.look[2] - base.pos[2]) * t)
      lift = Math.max(lift, top + 1.6 - (base.pos[1] + (base.look[1] - base.pos[1]) * t))
    }
    return frameView(x, round(base.pos[1] + lift), z, shot.heading, shot.tilt, shot.distance)
  }
  const views = VIEWS.map(view => ({ name: view.name, ...frame(view) }))
  views.push({ name: 'overview', ...frameView(round(plan.toX(20)), 70, round(plan.toZ(-120) + 50), 0, -54, 82) })

  // The frame along the Mall that faces the sun comes first: west in the evening and east in the morning.
  const scenic = SCENIC.map(frame)
  if (sun[0] > 0) scenic.unshift(...scenic.splice(1, 1))

  // The tower of Hamerschlag Hall is the high point that a visitor steers by.
  const hall = plan.blocks.find(block => block.campus?.code === 'HH')
  const landmark = hall
    ? { x: round(hall.x), y: round(hall.top + plan.storey * 3), z: round(hall.z) }
    : { x: 0, y: round(plan.ground(0, 0)), z: 0 }
  return { sites, perches: sites.map(perchOf), views, scenic, water: null, landmark }
}
