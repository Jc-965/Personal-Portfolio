import { useEffect, useLayoutEffect, useState, useCallback, useRef, Suspense } from 'react'
import { createPortal } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { setSketchbookCovering } from '../hero/heroCover'
import { WORLDS, newWorld, type World } from './worlds'
import { prepareTerrain } from './terrainCache'
import OpeningStudy from './OpeningStudy'
import { Pen } from './FieldArt'
import InkCursor from './InkCursor'
import Ridgeline from './Ridgeline'
import { readRidge } from '../ridgeProfile'
import ErrorBoundary from '../ErrorBoundary'
import useMediaQuery from '../../hooks/useMediaQuery'
import '../../styles/sketchbook.css'

// The renderer's chunk loads alongside the bake. The loaded component is kept in state and not behind
// React.lazy, because React holds back a suspended boundary's content for up to 300 ms after its fallback shows.
type SceneComponent = typeof import('./SketchbookScene').default
let sceneChunk: Promise<SceneComponent> | undefined
const loadScene = () => (sceneChunk ??= import('./SketchbookScene').then(module => module.default))

/** Length of the pencil drawing in sketchbook.css, in ms. */
const DRAWING_MS = 3400
/** When the scene starts to build, in ms from the first stroke. Every stroke and wash has finished by then. */
const BUILD_AT_MS = 2950

// `?world=1-4242` opens a chosen world and seed, so a landscape can be visited again or shared. Any other visit
// opens Cedar Lake with a fresh seed.
function firstWorld(): World {
  const match = /^(\d)-(\d{1,5})$/.exec(new URLSearchParams(window.location.search).get('world') ?? '')
  return match && Number(match[1]) < WORLDS.length ? { kind: Number(match[1]), seed: Number(match[2]) } : newWorld(0)
}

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
const PRIME_LIMIT_MS = 3000
/** A state that takes longer than this to present, in ms, had a pipeline built for it. */
const PRIME_STALL_MS = 50
/** This many states on time, counted from the second one, mean the browser already has the pipelines. */
const PRIME_WARM_STATES = 5

/** True once this page has built the opening's pipelines or has found them built. */
let openingPrimed = false
let priming: Promise<void> | undefined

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
 * App.tsx calls this when the pointer or the focus reaches the entrance, and the overlay waits for it before
 * the first stroke.
 */
export function primeOpening() {
  if (openingPrimed || matchMedia('(prefers-reduced-motion: reduce)').matches) return Promise.resolve()
  return priming ??= (async () => {
    const host = document.createElement('div')
    host.className = 'sketchbook-overlay sketchbook-prime'
    host.inert = true
    document.body.append(host)
    const root = createRoot(host)
    root.render(<><Sheet drawing/><IntroActions/></>)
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

/** The opening sheet: the pencil study with the title written under it. */
function Sheet({ drawing }: { drawing: boolean }) {
  return (
    <div className="sketchbook-overlay__paper" data-drawing={drawing || undefined} aria-hidden="true">
      <OpeningStudy/>
      <div className="sketchbook-landscape">
        <span>Jesse’s sketchbook</span>
        <svg viewBox="0 0 220 12"><path pathLength="1" d="M3 9Q63 1 215 6L107 10" /></svg>
      </div>
    </div>
  )
}

/** The two buttons under the opening. Without `onSkip` the drawing is over and a status line takes its place. */
function IntroActions({ onClose, onSkip }: { onClose?: () => void; onSkip?: () => void }) {
  return (
    <div className="sketch-intro-actions">
      <button className="sketch-btn" onClick={onClose}><Pen name="back"/> Portfolio</button>
      {onSkip || !onClose
        ? <button className="sketch-btn" onClick={onSkip}>Skip animation <Pen name="next"/></button>
        : <span role="status">Opening the valley…</span>}
    </div>
  )
}

interface SketchbookOverlayProps {
  onEntered: () => void
  onClose: () => void
  isExiting?: boolean
  onExitAnimationDone?: () => void
  showTutorialOnStart?: boolean
}

export default function SketchbookOverlay({
  onClose,
  onEntered,
  isExiting,
  onExitAnimationDone,
  showTutorialOnStart = false,
}: SketchbookOverlayProps) {
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)')
  const [skipped, setSkipped] = useState(false)
  const [world, setWorld] = useState(firstWorld)
  const [baked, setBaked] = useState(false)
  const [ready, setReady] = useState(false)
  const [flat, setFlat] = useState(() => !window.WebGL2RenderingContext || !!document.querySelector('.hero--fallback'))
  const book = useRef<HTMLDivElement>(null)
  const onReady = useCallback(() => setReady(true), [])
  const showFlat = useCallback(() => setFlat(true), [])
  const [changedWorld, setChangedWorld] = useState(false)
  const changeWorld = (next: World) => {
    setChangedWorld(true)
    setReady(false)
    setBaked(false)
    setWorld(next)
  }
  // Start the chunk and the bake before the first paint. The drawing's first frame is expensive to raster, and
  // work that waits for it starts late.
  const [Scene, setScene] = useState<SceneComponent | null>(null)
  useLayoutEffect(() => {
    if (flat) return
    let live = true
    loadScene().then(component => { if (live) setScene(() => component) }, () => { if (live) setFlat(true) })
    return () => { live = false }
  }, [flat])
  useLayoutEffect(() => {
    if (flat) return
    const controller = new AbortController()
    void prepareTerrain(world, controller.signal).then(() => {
      if (!controller.signal.aborted) setBaked(true)
    })
    return () => controller.abort()
  }, [flat, world])
  const entered = (skipped || reduced) && (ready || flat)

  // The drawing waits at its first frame until its pipelines exist. See primeOpening.
  const [primed, setPrimed] = useState(openingPrimed)
  const drawing = !skipped && !reduced
  useLayoutEffect(() => {
    if (primed || !drawing || !book.current) return
    let live = true
    const animations = book.current.getAnimations({ subtree: true })
    for (const animation of animations) animation.pause()
    // The drawing starts when the pipelines exist, and no later than the limit if the hidden pass is held up.
    const limit = new Promise<void>(resolve => window.setTimeout(resolve, PRIME_LIMIT_MS))
    void Promise.race([primeOpening().catch(() => {}), limit]).then(() => {
      if (!live) return
      for (const animation of animations) animation.play()
      setPrimed(true)
    })
    return () => {
      live = false
      for (const animation of animations) if (animation.playState === 'paused') animation.play()
    }
  }, [primed, drawing])

  // Building the scene stalls the page: the GPU creates a context, compiles the world's shaders, and builds
  // pipelines for the first frame, and nothing can animate smoothly meanwhile. The scene therefore mounts once
  // the strokes have finished, and that work runs behind the finished drawing. The chunk and the bake load
  // earlier, during the drawing, off the main thread.
  const [strokesDone, setStrokesDone] = useState(false)
  useEffect(() => {
    if (!primed || strokesDone || skipped || reduced) return
    const timer = window.setTimeout(() => setStrokesDone(true), BUILD_AT_MS)
    return () => window.clearTimeout(timer)
  }, [primed, strokesDone, skipped, reduced])
  const build = strokesDone || skipped || reduced

  useEffect(() => {
    if (entered && !isExiting && !flat) onEntered()
  }, [entered, flat, isExiting, onEntered])
  useEffect(() => {
    if (!primed || skipped || reduced) return
    const timer = window.setTimeout(() => setSkipped(true), DRAWING_MS)
    return () => window.clearTimeout(timer)
  }, [primed, skipped, reduced])
  useEffect(() => {
    if (ready || flat) return
    const timer = window.setTimeout(() => setFlat(true), 15000)
    return () => window.clearTimeout(timer)
  }, [ready, flat])

  useLayoutEffect(() => {
    const opener = document.activeElement
    const app = document.getElementById('root')
    const overflow = document.body.style.overflow
    setSketchbookCovering(true)
    document.documentElement.classList.add('sketchbook-mode')
    app?.setAttribute('inert', '')
    document.body.style.overflow = 'hidden'
    book.current?.focus({ preventScroll: true })
    return () => {
      setSketchbookCovering(false)
      document.documentElement.classList.remove('sketchbook-mode')
      app?.removeAttribute('inert')
      document.body.style.overflow = overflow
      if (opener instanceof HTMLElement) opener.focus({ preventScroll: true })
    }
  }, [])

  useEffect(() => {
    if (isExiting) {
      const delay = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 240
      const timer = window.setTimeout(() => onExitAnimationDone?.(), delay)
      return () => window.clearTimeout(timer)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || document.pointerLockElement) return
      // Nested dialogs register their Escape handler after the overlay's.
      if (!document.querySelector('.sketchbook-scene [role="dialog"]')) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isExiting, onClose, onExitAnimationDone])

  return createPortal(
    <div ref={book} tabIndex={-1} className="sketchbook-overlay" data-lenis-prevent="" data-leaving={isExiting || undefined} role="dialog" aria-modal="true" aria-label="Interactive sketchbook">
      <InkCursor/>
      <Sheet drawing={drawing}/>
      {!entered && <IntroActions onClose={onClose} onSkip={drawing ? () => setSkipped(true) : undefined}/>}
      {flat ? entered && <FlatBook onClose={onClose} leaving={!!isExiting}/> : (
        <ErrorBoundary label="Sketchbook terrain" fallback={<TerrainUnavailable onFailure={showFlat}/>}>
          <Suspense fallback={null}>
            {baked && Scene && build && <Scene onWorld={changeWorld} onClose={onClose} leaving={!!isExiting} entered={entered} onReady={onReady} showTutorialOnStart={showTutorialOnStart && !changedWorld} />}
          </Suspense>
        </ErrorBoundary>
      )}
    </div>,
    document.body,
  )
}

function TerrainUnavailable({ onFailure }: { onFailure: () => void }) {
  useEffect(onFailure, [onFailure])
  return null
}

function FlatBook({ onClose, leaving }: { onClose: () => void; leaving: boolean }) {
  return (
    <div className="sketchbook-scene sketchbook-scene--visible">
      <Ridgeline initial={readRidge()} paused={leaving}/>
      <button className="sketch-btn sketch-back-btn" onClick={onClose} aria-label="Back to portfolio">
        <Pen name="back"/> <span>Portfolio</span>
      </button>
      <p className="ridge-fallback" role="status">3D is unavailable. You can still play Ridgeline.</p>
    </div>
  )
}
