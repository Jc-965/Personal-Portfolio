/**
 * The DOM side of a pinned stage, shared by Teardown, Chapter, and RoleJourney: the copy ride, the readout's typing,
 * and the overlay of card labels, leader lines, and the click target. Each runs once per frame with no React render,
 * reads every layout value it needs before its first write, and writes through setStyle.
 */
import type { LabelPlace } from './labels.ts'
import { leaderDrawn, routeLeaders, type Box, type Point } from './leaders.ts'
import { RIDE_FADE, actCopyRide, clamp01, phoneRideScale, type ActWindow } from './timeline.ts'

/** Stage widths below this use the phone layout, matching the 767px breakpoint in teardown.css. */
export const NARROW_MAX = 768
/** CSS px the phone layout's copy region starts below the centrepiece's lowest projected point. */
export const FLOOR_GAP = 12
/** Milliseconds per character of a stage title's print. */
export const PRINT_SPEED = 14
/**
 * CSS px a phone readout keeps between its bottom border and the stage's bottom edge. The readout types from 3% of
 * its act, so on the way in it rises only from this line instead of from below the edge.
 */
const READOUT_CLEAR = 20

export type Ride = ReturnType<typeof actCopyRide>

/**
 * The value last written to each element's inline style property or attribute by setStyle. The copy ride and the
 * overlay rewrite every act, label, and leader each frame, and most of them have not moved, so only changed values
 * reach the DOM. The cache is correct only while nothing else writes these properties.
 */
const written = new WeakMap<Element, Map<string, string>>()

/** Writes a custom property (--name), the path's d attribute (d), or a camel-case style property, skipping unchanged values. */
export function setStyle(el: HTMLElement | SVGElement, prop: string, value: string) {
  let last = written.get(el)
  if (!last) written.set(el, (last = new Map()))
  if (last.get(prop) === value) return
  last.set(prop, value)
  if (prop === 'd') el.setAttribute('d', value)
  else if (prop.startsWith('--')) el.style.setProperty(prop, value)
  else el.style[prop as 'opacity' | 'transform' | 'strokeDashoffset'] = value
}

export const prefersReduced = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Each act's phone ride scale for the frame rideCopy is writing. Reused, so a frame allocates no array for it. */
const scales: number[] = []

/**
 * Rides every act's copy block with the scroll, writing --copy-y in svh (1svh is 1% of the 100svh stage) and --copy-o
 * on each act of `rail`, and returns each act's ride. A wide stage's ride spans the stage height. On phones the copy
 * region runs from the floor to the stage's bottom: `floorAt` returns the floor in stage px, --copy-floor on the rail
 * sets the region's top, and the rail's clip keeps a riding block off the centrepiece. Each block's ride is scaled to its
 * headroom (phoneRideScale). The readout of act `readout` (-1 for none) rides in only from READOUT_CLEAR above the
 * stage's bottom, since it types while it rides in. `lastFloor` holds the --copy-floor last written, so an unchanged
 * floor costs no layout.
 */
export function rideCopy(
  stage: HTMLElement,
  rail: HTMLElement,
  windows: readonly ActWindow[],
  progress: number,
  floorAt: (stageH: number, progress: number, stage: HTMLElement) => number,
  readout: number,
  lastFloor: { current: number },
): Ride[] {
  const stageH = stage.clientHeight || 1
  const narrow = stage.clientWidth < NARROW_MAX
  const acts = rail.children
  const floor = narrow ? Math.round(floorAt(stageH, progress, stage)) : 0
  const railTop = rail.offsetTop
  const rides = windows.map((_, i) => actCopyRide(windows, i, progress))
  // The rail clips at its top, which is the floor. An act rests on the rail's bottom, so on a short stage a tall one
  // can start above the floor. The rail then opens up to that act's top, and its first lines overlap the product's
  // lower edge instead of being cut off.
  let clip = floor
  for (let i = 0; i < acts.length; i++) {
    const actTop = narrow ? railTop + (acts[i] as HTMLElement).offsetTop : 0
    scales[i] = narrow ? phoneRideScale(stageH, floor, actTop) : stageH
    if (narrow && rides[i]?.opacity) clip = Math.min(clip, Math.max(0, actTop))
  }
  const block = narrow ? (acts[readout] as HTMLElement | undefined) : undefined
  const readoutDrop = block ? Math.max(0, stageH - READOUT_CLEAR - (railTop + block.offsetTop + block.offsetHeight)) : 0
  if (narrow && clip !== lastFloor.current) {
    lastFloor.current = clip
    rail.style.setProperty('--copy-floor', `${clip}px`)
  }
  for (let i = 0; i < acts.length; i++) {
    const ride = rides[i]
    if (!ride) continue
    const el = acts[i] as HTMLElement
    const scale = el === block && ride.y > 0 ? Math.min(scales[i], readoutDrop / RIDE_FADE[0]) : scales[i]
    setStyle(el, '--copy-y', `${((ride.y * scale * 100) / stageH).toFixed(2)}svh`)
    setStyle(el, '--copy-o', ride.opacity.toFixed(3))
  }
  return rides
}

/**
 * Types the readout of `act` (an act element of the rail) line by line, through --typed on each line. Line i starts
 * at 3% of the act plus i / (2.2 n) for n lines, so the last line completes at about 48% whatever the count.
 */
export function typeReadout(act: Element | undefined, local: number) {
  act?.querySelectorAll<HTMLElement>('.teardown__readout li').forEach((li, i, all) => {
    setStyle(li, '--typed', clamp01((local - 0.03) * all.length * 2.2 - i).toFixed(3))
  })
}

/** Moves each card label to its place, in stage px, and shows it while its place is on. */
export function placeLabels(labels: readonly HTMLElement[], places: readonly (LabelPlace | null)[]) {
  labels.forEach((label, k) => {
    const place = places[k]
    if (place) setStyle(label, 'transform', `translate3d(${place.left.toFixed(1)}px, ${place.top.toFixed(1)}px, 0)`)
    label.classList.toggle('is-on', place?.on ?? false)
  })
}

/**
 * Draws every anchored callout's leader for one frame. A callout carries data-anchor (its path's key), data-point (its
 * anchor's key in `anchors`), data-act, and data-index (its place in the act). Its leader shows while its act's copy
 * shows (`rides`, from rideCopy), and on phones only while the callout's middle is below the rail's top, where the
 * rail's clip would hide it. leaders.ts routes each act's leaders from the callouts' rects, read here only for acts
 * whose copy is showing, and sets how far each has drawn. `anchors` is null while no centrepiece is drawn, which
 * hides every leader, and its points are stage px, or viewport px with `viewport` set. The leaders of act `gated`
 * draw only as far as `gate`, 0 to 1.
 *
 * Every rect is read before the first write. Call it after every other read of the frame and before any other write.
 */
export function placeLeaders(
  stage: HTMLElement,
  rail: HTMLElement | null,
  svg: SVGSVGElement,
  stageRect: DOMRect,
  rides: readonly Ride[],
  anchors: ReadonlyMap<string, Point | null> | null,
  viewport = false,
  gated = -1,
  gate = 1,
) {
  const narrow = stageRect.width < NARROW_MAX
  const clipTop = narrow && rail ? rail.getBoundingClientRect().top : -Infinity
  const leaders = Array.from(stage.querySelectorAll<HTMLElement>('.teardown__callout[data-anchor]'), (label) => {
    const key = label.dataset.anchor ?? ''
    const act = Number(label.dataset.act ?? -1)
    const ride = rides[act]
    const rect = anchors && ride && ride.opacity > 0 ? label.getBoundingClientRect() : null
    const box: Box | null = rect && rect.top + rect.height / 2 >= clipTop
      ? { left: rect.left - stageRect.left, top: rect.top - stageRect.top, right: rect.right - stageRect.left, bottom: rect.bottom - stageRect.top }
      : null
    const at = anchors?.get(label.dataset.point ?? '') ?? null
    return {
      key,
      act,
      index: Number(label.dataset.index ?? 0),
      box,
      anchor: at && viewport ? { x: at.x - stageRect.left, y: at.y - stageRect.top } : at,
      path: svg.querySelector<SVGPathElement>(`path[data-anchor="${key}"]`),
    }
  })
  // The callouts are in DOM order, which is callout order within each act whatever order teardown.css shows.
  const routes = new Map<string, Point[] | null>()
  for (const act of new Set(leaders.map((leader) => leader.act))) {
    const group = leaders.filter((leader) => leader.act === act)
    const route = routeLeaders(group.map((leader) => leader.box), group.map((leader) => leader.anchor), narrow)
    group.forEach((leader, k) => routes.set(leader.key, route[k]))
  }
  for (const { key, act, index, path } of leaders) {
    if (!path) continue
    const route = routes.get(key)
    const ride = rides[act]
    const drawn = leaderDrawn(ride, index) * (act === gated ? gate : 1)
    const reveal = route && ride ? drawn * ride.opacity : 0
    if (!route || reveal <= 0) {
      setStyle(path, 'opacity', '0')
      continue
    }
    // The path runs from the callout to the anchor, and its pathLength of 1 lets the dash draw it in from the
    // callout's side whatever its pixel length.
    setStyle(path, 'd', route.map((point, k) => `${k ? 'L' : 'M'}${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join(''))
    setStyle(path, 'strokeDashoffset', (1 - drawn).toFixed(3))
    setStyle(path, 'opacity', (0.75 * reveal).toFixed(3))
  }
}

/** Places the click target over `rect`, the centrepiece's projected bounds in stage px, or collapses it with null. */
export function placeHit(hit: HTMLElement | null, rect: { left: number; top: number; width: number; height: number } | null) {
  if (!hit) return
  setStyle(hit, '--hit-x', `${(rect?.left ?? 0).toFixed(1)}px`)
  setStyle(hit, '--hit-y', `${(rect?.top ?? 0).toFixed(1)}px`)
  setStyle(hit, '--hit-w', `${(rect?.width ?? 0).toFixed(1)}px`)
  setStyle(hit, '--hit-h', `${(rect?.height ?? 0).toFixed(1)}px`)
}
