import { useEffect, useLayoutEffect, useState, useCallback, useRef, Suspense } from 'react'
import { createPortal } from 'react-dom'
import { setSketchbookCovering } from '../hero/heroCover'
import { WORLDS, newWorld, type World } from './worlds'
import { prepareTerrain } from './terrainCache'
import { OpeningSheet, IntroActions } from './OpeningSheet'
import { PRIME_LIMIT_MS, isOpeningPrimed, primeOpening } from './primeOpening'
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

// Build the opening's GPU pipelines as soon as this chunk loads. App.tsx fetches the chunk when the pointer or the
// focus reaches the entrance, which gives the hidden pass time to finish before a click.
void primeOpening().catch(() => {})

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
  const [primed, setPrimed] = useState(isOpeningPrimed)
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
      <OpeningSheet drawing={drawing}/>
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
