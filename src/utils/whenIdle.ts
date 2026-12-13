/**
 * Idle scheduling for work that can wait. This module imports nothing, so a component can use it without pulling
 * a renderer into its chunk.
 */

/**
 * Runs `run` in an idle period, or after `timeout` ms at the latest. Returns a function that cancels the run.
 *
 * Safari has no requestIdleCallback. There the run waits for the scroll to rest (whenScrollRests) or for `timeout`,
 * and then starts in a task after the next frame, which gives it a whole frame interval before the frame after. A
 * plain short timer would start it in the middle of a scroll. A hidden page produces no frames, so the run starts
 * at once there.
 */
export function whenIdle(run: () => void, timeout: number): () => void {
  if (typeof window.requestIdleCallback === 'function') {
    const id = window.requestIdleCallback(run, { timeout })
    return () => window.cancelIdleCallback(id)
  }
  let frame = 0
  let task = 0
  const cancelRest = whenScrollRests(() => {
    if (document.hidden) run()
    else frame = requestAnimationFrame(() => { task = window.setTimeout(run, 0) })
  }, timeout)
  return () => {
    cancelRest()
    cancelAnimationFrame(frame)
    window.clearTimeout(task)
  }
}

/** The longest a quiet run waits for the scroll to rest, and then for an idle period, ms. */
const QUIET_REST_WAIT = 4000
const QUIET_IDLE_WAIT = 1500

/**
 * Runs `run` in an idle period once the page has loaded, `settle` ms have passed since, and the scroll is at rest.
 * It is for work that prepares something ahead of need and can hold the page for tens of milliseconds. An idle
 * period alone arrives within a second of the load event, while the page is still making its entrance, and on a
 * first visit the browser is then busy with every shader and font it has not seen. Returns a function that cancels
 * the run.
 */
export function whenQuiet(run: () => void, settle: number): () => void {
  let timer = 0
  let cancel: (() => void) | null = null
  const settled = () => {
    cancel = whenScrollRests(() => { cancel = whenIdle(run, QUIET_IDLE_WAIT) }, QUIET_REST_WAIT)
  }
  const loaded = () => { timer = window.setTimeout(settled, settle) }
  if (document.readyState === 'complete') loaded()
  else window.addEventListener('load', loaded, { once: true })
  return () => {
    window.removeEventListener('load', loaded)
    window.clearTimeout(timer)
    cancel?.()
  }
}

/** True when the visitor asked for reduced data use or is on a 2g connection, where nothing loads ahead of need. */
export function savesData(): boolean {
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection
  return !!connection && (connection.saveData === true || /2g$/.test(connection.effectiveType ?? ''))
}

/** Milliseconds without a scroll event after which the page counts as resting. */
const SCROLL_REST_MS = 100

/**
 * Runs `run` once the page has not scrolled for SCROLL_REST_MS, or after `maxWait` ms at the latest. A build of
 * tens of milliseconds freezes a smooth scroll that is in progress and passes unseen while the page is still.
 * Returns a function that cancels the run.
 */
export function whenScrollRests(run: () => void, maxWait: number): () => void {
  let rest = 0
  let deadline = 0
  const cancel = () => {
    window.clearTimeout(rest)
    window.clearTimeout(deadline)
    window.removeEventListener('scroll', onScroll)
  }
  const done = () => {
    cancel()
    run()
  }
  const onScroll = () => {
    window.clearTimeout(rest)
    rest = window.setTimeout(done, SCROLL_REST_MS)
  }
  window.addEventListener('scroll', onScroll, { passive: true })
  rest = window.setTimeout(done, SCROLL_REST_MS)
  deadline = window.setTimeout(done, maxWait)
  return cancel
}
