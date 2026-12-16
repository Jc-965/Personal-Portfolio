import { createRoot } from 'react-dom/client'
import { OpeningSheet, IntroActions } from './OpeningSheet'

// The first time the browser draws a kind of stroke, wash, or wipe at a given size, the GPU process builds a
// pipeline for it, and the page presents no frame until that is done. On a first visit those builds would
// interrupt the drawing each time an animation started. A second sheet therefore steps through the whole drawing
// first, one state per frame and at an opacity too low to see, so each pipeline exists when the drawing needs it.
// The browser keeps the pipelines. On a later visit the first states arrive on time and the rest are skipped.
const nextFrame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
/** Spacing of the states the hidden sheet steps through, in ms of the drawing. */
const PRIME_STEP_MS = 150
/** Extra states just after each animation starts, in ms from its start. A short stroke uses its own pipeline. */
const PRIME_STARTS_MS = [10, 30, 70]
/** Longest time the drawing waits for the hidden pass, in ms. */
export const PRIME_LIMIT_MS = 3000
/** A state that takes longer than this to present, in ms, had a pipeline built for it. */
const PRIME_STALL_MS = 50
/** This many states on time, counted from the second one, mean the browser already has the pipelines. */
const PRIME_WARM_STATES = 5

let openingPrimed = false
let priming: Promise<void> | undefined

/** Return whether this page has built the opening's pipelines or has found them built. */
export const isOpeningPrimed = () => openingPrimed

/** The moments of the drawing to present, in ms from its start: an even grid and the start of every animation. */
function primeTimes(animations: Animation[]) {
  const times: number[] = []
  let end = 0
  for (const animation of animations) {
    const timing = animation.effect?.getComputedTiming()
    if (!timing) continue
    const start = Number(timing.delay)
    end = Math.max(end, start + Number(timing.activeDuration))
    for (const offset of PRIME_STARTS_MS) times.push(start + offset)
  }
  for (let time = 0; time < end; time += PRIME_STEP_MS) times.push(time)
  times.push(end)
  times.sort((a, b) => a - b)
  // Two states closer than a frame apart would draw the same thing.
  return times.filter((time, index) => index === 0 || time - times[index - 1] > 8)
}

/**
 * Build the opening's pipelines by stepping a hidden copy of the drawing through its states across the page.
 * The overlay's module calls this when its chunk loads, and the overlay waits for it before the first stroke.
 * The overlay's stylesheet must be loaded first, because the hidden copy uses its rules.
 */
export function primeOpening() {
  if (openingPrimed || matchMedia('(prefers-reduced-motion: reduce)').matches) return Promise.resolve()
  return priming ??= (async () => {
    // The copy is inert and hidden from assistive technology, so its buttons cannot be reached or announced.
    const host = document.createElement('div')
    host.className = 'sketchbook-overlay sketchbook-prime'
    host.inert = true
    host.setAttribute('aria-hidden', 'true')
    document.body.append(host)
    const root = createRoot(host)
    root.render(<><OpeningSheet drawing/><IntroActions/></>)
    // React renders the sheet in a later task, and its animations exist once its styles have been computed.
    let animations: Animation[] = []
    for (let frame = 0; frame < 6 && !animations.length; frame++) {
      await nextFrame()
      animations = host.getAnimations({ subtree: true })
    }
    for (const animation of animations) animation.pause()
    // The first state draws the whole sheet for the first time, so its timing says nothing about pipelines.
    // After any late state the browser is known to be building them, and every state is presented.
    let onTime = -1
    let building = false
    for (const time of primeTimes(animations)) {
      for (const animation of animations) animation.currentTime = time
      const before = performance.now()
      await nextFrame()
      if (onTime >= 0 && performance.now() - before >= PRIME_STALL_MS) building = true
      onTime++
      if (!building && onTime >= PRIME_WARM_STATES) break
    }
    await nextFrame()
    root.unmount()
    host.remove()
    openingPrimed = true
  })()
}
