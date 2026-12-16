import { useCallback, useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { activity } from '../activity.ts'
import { provideInteraction, type Interaction } from '../interact.ts'
import type { PlacedObject } from '../placement.ts'
import Scatter, { type Ground, type Write } from '../Scatter'
import { activeWorld, groundHeight } from '../terrainCache.ts'
import { nearness } from '../useAction.ts'
import { campusTree } from '../vegetation.ts'
import { campusParts, releaseCampus } from './assemble.ts'
import { CAMPUS_DATA } from './campusData.ts'
import { FENCE_PAINTS, paintFence } from './furniture.ts'
import { FOLIAGE, campusFarTrees } from './greenery.ts'
import { campusMaterial } from './material.ts'
import { Sheet, box, tone } from './model.ts'
import { campusPlan, type Plan } from './plan.ts'
import { seasonOf, snowbound } from './season.ts'

// Keep even the low-detail trunks seated on the terrain after a stroke, undo or decay.
function DistantTrees({ plan, trees, isMobile, ...ground }: CampusProps & { plan: Plan }) {
  const { seed } = activeWorld()
  const spots = useMemo(() => campusFarTrees(plan, seed, isMobile, trees), [plan, seed, isMobile, trees])
  const geometry = useMemo(() => campusTree(true), [])
  const write = useCallback<Write>(({ scale }, out, i) => {
    const palette = FOLIAGE[seasonOf(seed)]
    out.scale.set(scale, scale * (.86 + .35 * ((i * 7) % 5) / 4), scale)
    out.color.set(palette[i % palette.length]).offsetHSL(((i * 13) % 7 - 3) * .006, 0, 0)
  }, [seed])
  return <Scatter {...ground} placements={spots} geometry={geometry} sway={.3} doubleSided write={write} />
}

/** Speed of the bus in world units per second, and how long it waits out of sight between two runs. */
const BUS_SPEED = 5
const BUS_PAUSE = 4
/** How far to the right of the centre line the bus drives. */
const BUS_LANE = .75

// A bus on Forbes Avenue. It drives the length of the avenue from west to east and starts again.
function Bus({ plan, material }: { plan: Plan; material: THREE.Material }) {
  const mesh = useRef<THREE.Mesh>(null)
  const { route, length, geometry } = useMemo(() => {
    // The avenue is mapped in pieces. It runs from west to east without doubling back, so its points in order of
    // x are the line of the street. A piece on a bridge takes the height of the deck, which is level between its ends.
    const points: [number, number, number][] = []
    for (const { line, bridge } of plan.roads.filter(road => road.name === 'Forbes Avenue')) {
      const last = line.length - 2
      const from = groundHeight(line[0], line[1]), to = groundHeight(line[last], line[last + 1])
      const span = Math.hypot(line[last] - line[0], line[last + 1] - line[1]) || 1
      for (let i = 0; i <= last; i += 2) {
        const share = Math.hypot(line[i] - line[0], line[i + 1] - line[1]) / span
        points.push([line[i], line[i + 1], bridge ? from + (to - from) * share : groundHeight(line[i], line[i + 1])])
      }
    }
    points.sort((a, b) => a[0] - b[0])
    // x, z, the height of the roadway, and the distance travelled, per point.
    const route: number[] = []
    let travelled = 0
    for (const [x, z, y] of points) {
      const k = route.length - 4
      const step = k < 0 ? 0 : Math.hypot(x - route[k], z - route[k + 1])
      if (k >= 0 && step < .05) continue
      travelled += step
      route.push(x, z, y, travelled)
    }
    const sheet = new Sheet()
    box(sheet, 0, .18, 0, .95, .78, 3.3, 0, tone('#f3f1ea'))
    box(sheet, 0, .5, 0, .97, .3, 3.0, 0, tone('#27313c'))
    box(sheet, 0, .2, 0, .98, .12, 3.32, 0, tone('#2f6fb3'))
    for (const z of [-1.1, 1.1]) for (const x of [-.44, .44]) box(sheet, x, 0, z, .14, .34, .42, 0, tone('#22242a'))
    return { route, length: travelled, geometry: sheet.build(() => 1) }
  }, [plan])
  useEffect(() => () => geometry.dispose(), [geometry])

  const segment = useRef(0)
  useFrame(({ clock }) => {
    const bus = mesh.current
    if (!bus || length < 10) return
    const travelled = clock.elapsedTime * BUS_SPEED % (length + BUS_PAUSE * BUS_SPEED)
    bus.visible = travelled < length
    if (!bus.visible) return
    // Find the piece of the route under the bus, starting from where it was on the last frame.
    let i = segment.current
    if (route[i * 4 + 3] > travelled) i = 0
    while (i * 4 + 7 < route.length && route[i * 4 + 7] < travelled) i++
    segment.current = i
    const a = i * 4, b = Math.min(route.length - 4, a + 4)
    const span = route[b + 3] - route[a + 3] || 1
    const t = Math.min(1, (travelled - route[a + 3]) / span)
    const dx = (route[b] - route[a]) / span, dz = (route[b + 1] - route[a + 1]) / span
    bus.position.set(
      route[a] + (route[b] - route[a]) * t - dz * BUS_LANE,
      route[a + 2] + (route[b + 2] - route[a + 2]) * t + .1,
      route[a + 1] + (route[b + 1] - route[a + 1]) * t + dx * BUS_LANE,
    )
    bus.rotation.y = Math.atan2(dx, dz)
  })
  return <mesh ref={mesh} geometry={geometry} material={material} />
}

interface CampusProps extends Ground {
  isMobile: boolean
  /** The trees that are drawn in full, which the distant trees leave out. */
  trees: PlacedObject[]
}

type CampusParts = ReturnType<typeof campusParts>

/** Give the Fence a coat of paint. Only the Fence's own vertices are sent to the GPU again. */
function repaintFence(solid: THREE.BufferGeometry, fence: CampusParts['furniture']['fence'], coat: number) {
  const tones = solid.attributes.tone as THREE.BufferAttribute
  paintFence(tones.array as Float32Array, fence, coat)
  tones.addUpdateRange(fence.first * 3, fence.count * 3)
  tones.needsUpdate = true
}

/** Build the campus geometry for a plan and a level of detail. The Fence's colours in it are repainted in place. */
function useCampusParts(plan: ReturnType<typeof campusPlan>, isMobile: boolean) {
  return useMemo(() => campusParts(plan, isMobile), [plan, isMobile])
}

/**
 * The campus in the scene: every building and piece of furniture in one draw call, the surfaces on the ground in
 * a second, the distant trees in a third, and the bus. The Fence can be painted.
 */
export default function Campus({ isMobile, trees, ...terrain }: CampusProps) {
  const world = activeWorld()
  const plan = useMemo(() => campusPlan(CAMPUS_DATA), [])
  const parts = useCampusParts(plan, isMobile)
  const snowy = snowbound(world)
  const solid = useMemo(() => campusMaterial(false, snowy), [snowy])
  const ground = useMemo(() => campusMaterial(true), [])
  useEffect(() => () => releaseCampus(parts), [parts])
  useEffect(() => () => {
    solid.dispose()
    ground.dispose()
  }, [solid, ground])

  // Painting the Fence gives it the next coat.
  useEffect(() => {
    const { fence } = parts.furniture
    let coat = parts.paint
    const repaint = () => {
      coat = (coat + 1) % FENCE_PAINTS.length
      repaintFence(parts.solid, fence, coat)
    }
    const offer: Interaction = { id: 'fence', label: 'Paint the Fence', distance: 0, act: repaint }
    return provideInteraction(view => {
      if (activity.kind !== 'walk') return null
      offer.distance = nearness(view, fence.x, fence.y + .6, fence.z, fence.half + 1.6)
      return offer.distance === Infinity ? null : offer
    })
  }, [parts])

  return (
    <>
      <mesh geometry={parts.solid} material={solid} frustumCulled={false} />
      <mesh geometry={parts.ground} material={ground} frustumCulled={false} renderOrder={1} />
      <DistantTrees {...terrain} plan={plan} trees={trees} isMobile={isMobile} />
      <Bus plan={plan} material={solid} />
    </>
  )
}
