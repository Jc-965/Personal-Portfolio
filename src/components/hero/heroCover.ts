/**
 * A signal outside React that says whether an opaque sheet spans the whole
 * viewport, including the hero, pinned chapters and the sketchbook. While one covers,
 * the page background canvas beneath is invisible and skips painting.
 *
 * Each producer reports under its own key, and Background listens for changes
 * to the combined state.
 */

type CoverListener = (covering: boolean) => void

const sources = new Set<string>()
const listeners = new Set<CoverListener>()

/** Marks one producer as covering or not. Listeners hear only changes to the combined state. */
export function setCovering(source: string, next: boolean) {
  const before = sources.size > 0
  if (next) sources.add(source)
  else sources.delete(source)
  const after = sources.size > 0
  if (after !== before) listeners.forEach((listener) => listener(after))
}

export function setHeroCovering(next: boolean) {
  setCovering('hero', next)
}

/** True while any producer covers, not only the hero. */
export function isHeroCovering() {
  return sources.size > 0
}

/** Subscribe to changes of the combined state. Returns the unsubscribe function. */
export function onHeroCover(listener: CoverListener) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

// The sketchbook also covers the other WebGL canvases. They need its individual
// signal even when the background is already covered by a pinned stage.
const sketchbookListeners = new Set<CoverListener>()
export const coveredBySketchbook = () => sources.has('sketchbook')

export function setSketchbookCovering(next: boolean) {
  if (coveredBySketchbook() === next) return
  setCovering('sketchbook', next)
  sketchbookListeners.forEach(listener => listener(next))
}

export function onSketchbookCover(listener: CoverListener) {
  sketchbookListeners.add(listener)
  return () => { sketchbookListeners.delete(listener) }
}
