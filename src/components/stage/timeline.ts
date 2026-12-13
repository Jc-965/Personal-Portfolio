/**
 * Pure scroll timeline shared by every pinned stage (the teardown, the project chapters, and the role journeys):
 * act windows, progress within them, the copy's ride through an act, the home preview's mapping, and the rooms each
 * act shows. Progress runs from 0 to 1 over the whole story. It also holds the scalar ramps and eases that the
 * stages and the chapter scenes shape their motion with.
 */

export const clamp01 = (value: number) => Math.min(1, Math.max(0, value))
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t

/** 0 at or below `a`, 1 at or above `b`, linear between. */
export const ramp = (t: number, a: number, b: number) => clamp01((t - a) / Math.max(1e-9, b - a))

/** Cubic smoothstep of `t` across [a, b]: the ramp eased in and out, with zero slope at both ends. */
export function smoothRamp(t: number, a: number, b: number): number {
  const x = ramp(t, a, b)
  return x * x * (3 - 2 * x)
}

/** Quintic smootherstep of `t`, clamped to 0 to 1, with zero velocity and acceleration at both ends. */
export const smoother = (t: number) => {
  const x = clamp01(t)
  return x * x * x * (x * (x * 6 - 15) + 10)
}

/** Eases `from` toward `to` with time constant `tc` seconds, landing on it once within 1e-4. */
export const approach = (from: number, to: number, dt: number, tc: number) => (Math.abs(to - from) < 1e-4 ? to : from + (to - from) * (1 - Math.exp(-dt / tc)))

export interface ActWindow<K extends string = string> {
  key: K
  /** Story progress where the act begins, 0 to 1. */
  start: number
  end: number
}

/**
 * Share of `dwell`'s motion moved from the middle to the ends. Below 1 keeps dwell monotonic. At 0.75 the copy
 * still drifts through the middle of its act at 25% of the mean rate, so an act rests on its copy without the
 * stage looking frozen.
 */
const LINGER = 0.75
/** Vertical travel of the copy block, in stage heights, from local 0 to local 1. */
const RIDE = 0.9
/**
 * |y| at which the copy starts to fade, and |y| at which it is gone. A phone ride is scaled so a block's top meets
 * the product floor at the first value (phoneRideScale), so the clip and the fade start together.
 */
export const RIDE_FADE: readonly [number, number] = [0.32, 0.45]
/** Smallest phone ride scale, as a fraction of the stage height, so a block with no headroom still moves. */
const RIDE_FLOOR = 0.08

export function totalSpan(acts: readonly { span: number }[]): number {
  return acts.reduce((sum, act) => sum + act.span, 0)
}

/** Contiguous windows over story progress, sized by each act's span. The last window ends at exactly 1. */
export function actWindows<K extends string>(acts: readonly { key: K; span: number }[]): ActWindow<K>[] {
  const total = totalSpan(acts)
  let at = 0
  return acts.map((act, i) => {
    const start = at / total
    at += act.span
    return { key: act.key, start, end: i === acts.length - 1 ? 1 : at / total }
  })
}

/** The act containing `progress`. A boundary belongs to the act that starts there, and progress 1 to the last act. */
export function actAt<K extends string>(windows: readonly ActWindow<K>[], progress: number): { index: number; key: K; local: number } {
  const p = clamp01(progress)
  let index = windows.findIndex((w) => p < w.end)
  if (index < 0) index = windows.length - 1
  const w = windows[index]
  return { index, key: w.key, local: ramp(p, w.start, w.end) }
}

/** Progress within one act: 0 before it, 1 after it. Chained effects rely on that monotonic shape. */
export function localOf<K extends string>(windows: readonly ActWindow<K>[], key: K, progress: number): number {
  const w = windows.find((entry) => entry.key === key)
  if (!w) return 0
  return ramp(progress, w.start, w.end)
}

/**
 * Progress eased to linger: 0 to 1 over 0 to 1, moving fastest at the ends and at 1 - LINGER of the mean rate
 * through the middle. Monotonic, with dwell(0.5) exactly 0.5, so motion built on it is at its midpoint halfway
 * through.
 */
export function dwell(t: number): number {
  const x = clamp01(t)
  return x + (LINGER * Math.sin(2 * Math.PI * x)) / (2 * Math.PI)
}

/**
 * The copy block's ride across its act. `y` is its vertical offset in units of the ride scale (the stage height on
 * wide stages, phoneRideScale on phones): +0.45 at local 0 (below centre), 0 at 0.5, and -0.45 at 1, slower through
 * the middle of the act. `opacity` is 1 while |y| <= 0.32, which holds from about 0.085 to 0.915 of the act, and 0
 * once |y| reaches 0.45.
 */
export function copyRide(local: number): { y: number; opacity: number } {
  const y = RIDE / 2 - RIDE * dwell(local)
  return { y, opacity: 1 - smoothRamp(Math.abs(y), RIDE_FADE[0], RIDE_FADE[1]) }
}

/**
 * The phone layout's ride scale in stage px. The copy region runs from `floor` to the stage's bottom, and a block
 * rests at the region's bottom with its top at `top`. The scale fits the block's headroom, so that on the way out its
 * top meets the floor at |y| = RIDE_FADE[0], where the fade starts. The ride is symmetric, so on the way in the block
 * starts as far below its rest, past the stage's bottom, and rises in from the edge. A block taller than the region
 * is scaled by its overflow instead, so its top shows at the same point on the way in and its bottom from rest on.
 * The full travel is capped to the region's height.
 */
export function phoneRideScale(stageH: number, floor: number, top: number): number {
  return Math.min((stageH - floor) / RIDE, Math.max(RIDE_FLOOR * stageH, Math.abs(top - floor) / RIDE_FADE[0]))
}

/**
 * Share of the arrival over which its copy holds the centre, which is also where the arrival's reveal completes
 * (REVEAL_END in teardown/rig.ts) and where the home page's preview ends. The copy is in place when the stage pins
 * and rides out over the act's last 35%, so the preview's last frame and the journey's frame at the same progress
 * are identical, copy included.
 */
export const EDGE_HOLD = 0.65

/** Viewport-heights the home page's preview holds its last frame, with the centrepiece clickable, before it unpins. */
export const PREVIEW_HOLD = 0.6

/** Story progress at the end of the preview: the arrival's reveal complete, the copy still centred. */
export function previewEnd(acts: readonly { span: number }[]): number {
  return (EDGE_HOLD * acts[0].span) / totalSpan(acts)
}

/** Viewport-heights of the preview track's travel: the arrival up to previewEnd at the journey's rate, then the hold. */
export function previewTravel(acts: readonly { span: number }[]): number {
  return previewEnd(acts) * totalSpan(acts) + PREVIEW_HOLD
}

/** Story progress at `fraction` of the preview track's travel. It moves at the journey's rate and stops at previewEnd. */
export function previewProgress(fraction: number, acts: readonly { span: number }[]): number {
  return Math.min(previewEnd(acts), (clamp01(fraction) * previewTravel(acts)) / totalSpan(acts))
}

/**
 * Rest points (story progress) as fractions of the current track's travel. The preview's track runs previewTravel
 * viewport-heights for the whole story's totalSpan, and keeps only the rests up to its end.
 */
export function trackRests(rests: readonly number[], acts: readonly { span: number }[], preview: boolean): number[] {
  const scale = preview ? totalSpan(acts) / previewTravel(acts) : 1
  const last = preview ? previewEnd(acts) + 1e-9 : 1
  return rests.filter((r) => r <= last).map((r) => r * scale)
}

/**
 * Share of the last act over which its copy rides in to the centre, where it then holds until the stage unpins.
 * In the teardown the copy settles before the phone reaches its close pose at 0.5 and rests with it until the
 * room starts to dissolve at 0.66 (ROOM_REVEAL in teardown/rig.ts).
 */
const CLOSE_SETTLE = 0.4
/**
 * Share of a `glass` act (only the teardown has one) that its copy waits before riding in. The callouts are then
 * fully opaque from about 0.195 of the act, as the first leader draws (the stack's explode passes 0.5 at 0.2,
 * GLASS_APART in Teardown.tsx), and they still leave by the act's end. Without the wait they stand opaque beside
 * an unparted phone with no leaders.
 */
const GLASS_LATE = 0.12

/**
 * The copy ride of act `index` at story `progress`. The stage component moves the copy with it and the composite's
 * copy shade follows the same block, so both must read it from here. Two acts' copy is never visible at once,
 * since each act's copy is transparent at every boundary it shares with another act.
 */
export function actCopyRide<K extends string>(windows: readonly ActWindow<K>[], index: number, progress: number): { y: number; opacity: number } {
  const local = localOf(windows, windows[index].key, progress)
  if (index === 0) return copyRide(0.5 + 0.5 * ramp(local, EDGE_HOLD, 1))
  if (index === windows.length - 1) return copyRide(0.5 * ramp(local, 0, CLOSE_SETTLE))
  if (windows[index].key === 'glass') return copyRide(ramp(local, GLASS_LATE, 1))
  return copyRide(local)
}

/** Room gain in an act with a room, and the gain an act without one holds the previous room at. */
const BACKDROP_GAIN = 0.9
const HELD_GAIN = 0.3

/**
 * Backdrop pair, dissolve, gain, and glyph-only amount for a progress. An act
 * without a room holds the nearest earlier room at HELD_GAIN. Every change
 * eases over `swap` of progress from the start of the act that makes it,
 * or 70% of an act shorter than that allows, so each room's weight and the
 * gain are continuous across act boundaries. The indices a and b can
 * swap at a boundary, with mix compensating, so callers must not interpolate
 * a or b directly. Index -1 means no room, which happens only before the
 * first act that has one.
 */
export function backdropAt<K extends string>(windows: readonly ActWindow<K>[], backdrops: readonly (number | null)[], progress: number, swap: number): { a: number; b: number; mix: number; gain: number; glyphOnly: number } {
  const { index, local } = actAt(windows, progress)
  const cur = backdrops[index] ?? null
  const prev = index > 0 ? backdrops[index - 1] ?? null : cur
  let held: number | null = null
  for (let i = index - 1; i >= 0 && held === null; i--) held = backdrops[i] ?? null
  const win = windows[index]
  const s = smoothRamp(local, 0, Math.min(0.7, swap / Math.max(1e-9, win.end - win.start)))
  if (cur !== null && prev !== null) return { a: prev, b: cur, mix: prev === cur ? 1 : s, gain: BACKDROP_GAIN, glyphOnly: 0 }
  if (cur !== null && held !== null) return { a: held, b: cur, mix: held === cur ? 1 : s, gain: lerp(HELD_GAIN, BACKDROP_GAIN, s), glyphOnly: 1 - s }
  if (cur !== null) return { a: cur, b: cur, mix: 1, gain: BACKDROP_GAIN * s, glyphOnly: 0 }
  if (held === null) return { a: -1, b: -1, mix: 1, gain: 0, glyphOnly: 1 }
  if (prev !== null) return { a: held, b: held, mix: 1, gain: lerp(BACKDROP_GAIN, HELD_GAIN, s), glyphOnly: s }
  return { a: held, b: held, mix: 1, gain: HELD_GAIN, glyphOnly: 1 }
}
