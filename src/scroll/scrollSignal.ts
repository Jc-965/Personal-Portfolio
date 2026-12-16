/**
 * The page's scroll state for render loops outside React: progress from 0 to 1
 * and velocity. ScrollProvider updates it from an animation frame, and canvas
 * loops read it or subscribe without causing a React render.
 */

import { lenisRef } from './lenisRef'

type ScrollListener = (progress: number, velocity: number, time: number, position: number) => void

let progress = 0
/** CSS px per millisecond between the last two updates. */
let velocity = 0
let lastY = 0
let lastTime = 0
let maxScroll = 0

const listeners = new Set<ScrollListener>()

/** Re-reads the scrollable range. It measures layout, so call it when the document or viewport resizes, not per frame. */
export function refreshScrollBounds() {
  maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight)
}

/** Reads the scroll offset and notifies the listeners. `time` is the animation frame's timestamp. */
export function updateScrollSignal(time: number) {
  const y = window.scrollY
  const next = maxScroll > 0 ? Math.min(1, Math.max(0, y / maxScroll)) : 0
  const dt = lastTime ? Math.max(1, time - lastTime) : 16
  velocity = (y - lastY) / dt
  progress = next
  lastY = y
  lastTime = time
  // A canvas can follow the fractional position in this same frame, before
  // the browser rounds the document offset and sends its next scroll event.
  const lenis = lenisRef.current
  const position = lenis?.isScrolling === 'smooth' ? lenis.animatedScroll : y
  listeners.forEach((listener) => listener(progress, velocity, time, position))
}

/**
 * The window's scroll offset in CSS px. While Lenis is animating, it moves the
 * page once per frame in ScrollProvider's loop, and the signal records the
 * offset right after that write. Scroll handlers and later frame callbacks
 * reuse that value, because reading window.scrollY after a DOM write forces a
 * style and layout pass. Otherwise this reads window.scrollY.
 */
export function pageScrollY() {
  return lenisRef.current?.isScrolling === 'smooth' ? lastY : window.scrollY
}

export function getScrollProgress() {
  return progress
}

export function getScrollVelocity() {
  return velocity
}

/** Subscribes to scroll updates. Returns the unsubscribe function. */
export function onScroll(listener: ScrollListener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
