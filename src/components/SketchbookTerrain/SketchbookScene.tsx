import { useRef, useCallback, useEffect, useState } from 'react'
import SketchbookCanvas, {
  type SketchbookCanvasCaptureSet,
  type SketchbookCanvasHandle,
} from './SketchbookCanvas'
import type { SketchbookInteractionMode } from './sketchbookCamera.ts'
import type { AnimalInteractionKind, SketchCursorState } from './animals/AnimalInteraction'
import SketchCounter from './SketchCounter'
import SketchbookTutorial from './SketchbookTutorial'
import useTouchDevice from '../../hooks/useTouchDevice'
import useDialogFocus from '../../hooks/useDialogFocus'

interface SketchbookSceneProps {
  onClose: () => void
  showTutorialOnStart?: boolean
}

type CaptureVariant = keyof SketchbookCanvasCaptureSet

// The two cards on the contact sheet. `tilt` becomes the card's --card-tilt.
const PHOTO_VARIANTS: { key: CaptureVariant; label: string; note: string; tag: string; tilt: string }[] = [
  {
    key: 'current',
    label: 'your camera',
    note: 'The exact framing from where you are standing.',
    tag: 'field note',
    tilt: '-1.1deg',
  },
  {
    key: 'recommended',
    label: 'recommended angle',
    note: 'A cleaner postcard view picked for the terrain.',
    tag: 'curated',
    tilt: '1.3deg',
  },
]

// ClipboardItem takes a Blob, and fetch decodes a data URL into one.
const dataUrlToBlob = async (dataUrl: string) => {
  const response = await fetch(dataUrl)
  return response.blob()
}

const createCaptureFilename = (variant: CaptureVariant) => {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  return `sketchbook-${variant}-${stamp}.png`
}

/**
 * The sketchbook's interface around the 3D canvas: the drawn cursor and ink splats, the floating controls, photo
 * capture and the contact sheet, and the tutorial. It owns the state that the canvas and the controls share.
 */
export default function SketchbookScene({
  onClose,
  showTutorialOnStart = false,
}: SketchbookSceneProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const photoSheetRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<SketchbookCanvasHandle | null>(null)
  const cursorRef = useRef<HTMLDivElement>(null)
  const [interactionMode, setInteractionMode] = useState<SketchbookInteractionMode>('sculpt')
  const [cursorState, setCursorState] = useState<SketchCursorState>('default')
  const [cursorClicking, setCursorClicking] = useState(false)
  const [cursorOverUi, setCursorOverUi] = useState(false)
  const [tutorialOpen, setTutorialOpen] = useState(showTutorialOnStart)
  const [inkSplats, setInkSplats] = useState<{ id: number; x: number; y: number; kind: AnimalInteractionKind }[]>([])
  const splatIdRef = useRef(0)
  const clickResetRef = useRef<number | null>(null)
  const [uiHidden, setUiHidden] = useState(false)
  const [captureState, setCaptureState] = useState<'idle' | 'capturing' | 'preview'>('idle')
  const [captures, setCaptures] = useState<SketchbookCanvasCaptureSet | null>(null)
  const [captureStillImage, setCaptureStillImage] = useState<string | null>(null)
  const [selectedCapture, setSelectedCapture] = useState<CaptureVariant>('current')
  const [captureNotice, setCaptureNotice] = useState('')
  const [sculptEnabled, setSculptEnabled] = useState(false)
  const [explorePointerLocked, setExplorePointerLocked] = useState(false)
  const isTouchDevice = useTouchDevice()

  const spawnSplat = useCallback((kind: AnimalInteractionKind, x: number, y: number) => {
    const id = splatIdRef.current++
    setInkSplats(prev => [...prev, { id, x, y, kind }])
    setTimeout(() => {
      setInkSplats(prev => prev.filter(s => s.id !== id))
    }, 900)
  }, [])

  // The drawn cursor follows the pointer through direct style writes, so a mouse move does not re-render the scene.
  const setCursorPosition = useCallback((clientX: number, clientY: number) => {
    if (!cursorRef.current) return
    cursorRef.current.style.left = `${clientX}px`
    cursorRef.current.style.top = `${clientY}px`
    cursorRef.current.style.opacity = '1'
  }, [])

  // Over the controls, the drawn cursor keeps its default shape, even above an animal it could grab.
  const isSketchCursorUiTarget = useCallback((target: EventTarget | null) => {
    const element = target instanceof Element ? target : null
    return Boolean(
      element?.closest(
        '.sketch-tutorial, .sketch-tutorial-shell, .sketch-tutorial-backdrop, .sketch-ui-surface, .sketch-back-btn, .sketch-btn, .sketch-photo-sheet, .sketch-photo-sheet-backdrop, .sketch-counter, .sketch-counter__button, .sketch-photo-card__frame, button, input, a, [role="button"]',
      ),
    )
  }, [])

  const onMouseMove = useCallback((e: React.MouseEvent) => {
    if (isTouchDevice) return
    setCursorPosition(e.clientX, e.clientY)
    const nextCursorOverUi = isSketchCursorUiTarget(e.target)
    setCursorOverUi(current => (current === nextCursorOverUi ? current : nextCursorOverUi))
  }, [isSketchCursorUiTarget, isTouchDevice, setCursorPosition])

  const onMouseLeave = useCallback(() => {
    if (isTouchDevice) return
    if (cursorRef.current) cursorRef.current.style.opacity = '0'
    setCursorOverUi(false)
  }, [isTouchDevice])

  // The scene starts transparent and fades in through a CSS transition once it has rendered.
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    requestAnimationFrame(() => setVisible(true))
  }, [])

  useEffect(() => {
    if (!captureNotice) return undefined
    const timeout = window.setTimeout(() => setCaptureNotice(''), 2400)
    return () => window.clearTimeout(timeout)
  }, [captureNotice])

  useEffect(() => {
    return () => {
      if (clickResetRef.current) {
        window.clearTimeout(clickResetRef.current)
      }
    }
  }, [])

  // Animals can only be grabbed while sculpting is on, so any other mode resets the cursor shape.
  useEffect(() => {
    if (interactionMode === 'sculpt' && sculptEnabled) return
    setCursorState('default')
    setCursorClicking(false)
  }, [interactionMode, sculptEnabled])

  // A pointer locked for explore mode cannot be over the controls.
  useEffect(() => {
    if (isTouchDevice || !explorePointerLocked || interactionMode !== 'explore') return
    setCursorOverUi(false)
  }, [explorePointerLocked, interactionMode, isTouchDevice])

  // A native drag or text selection would show the system cursor for its duration.
  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const prevent = (e: Event) => e.preventDefault()
    el.addEventListener('dragstart', prevent)
    el.addEventListener('selectstart', prevent)
    return () => {
      el.removeEventListener('dragstart', prevent)
      el.removeEventListener('selectstart', prevent)
    }
  }, [])

  const closePreview = useCallback(() => {
    setCaptureState('idle')
    setCaptures(null)
    setCaptureStillImage(null)
    setSelectedCapture('current')
  }, [])
  useDialogFocus(photoSheetRef, closePreview, captureState === 'preview')

  const openTutorial = useCallback(() => {
    if (captureState === 'preview') {
      closePreview()
    }
    setTutorialOpen(true)
  }, [captureState, closePreview])
  // Stable, because useDialogFocus restarts and moves focus again whenever onClose changes.
  const closeTutorial = useCallback(() => setTutorialOpen(false), [])

  // The handoff layer covers the scene while the camera jumps to the recommended angle. It shows the first photo
  // as soon as that photo is taken, and the contact sheet opens once both are ready.
  const onCaptureRequest = useCallback(async () => {
    if (!canvasRef.current || captureState !== 'idle') return

    setCaptureNotice('')
    setCaptures(null)
    setCaptureStillImage(null)
    setCaptureState('capturing')

    try {
      const nextCaptures = await canvasRef.current.capturePhotos({
        onCurrentCaptured: current => {
          setCaptureStillImage(current)
        },
      })
      setCaptures(nextCaptures)
      setCaptureStillImage(current => current ?? nextCaptures.current)
      setSelectedCapture('current')
      setCaptureState('preview')
    } catch (error) {
      console.error('Sketch photo capture failed', error)
      setCaptureState('idle')
      setCaptureStillImage(null)
      setCaptureNotice('Photo capture failed. Try again.')
    }
  }, [captureState])

  const saveCapture = useCallback((variant: CaptureVariant) => {
    if (!captures) return

    setSelectedCapture(variant)
    const link = document.createElement('a')
    link.href = captures[variant]
    link.download = createCaptureFilename(variant)
    document.body.appendChild(link)
    link.click()
    link.remove()
    setCaptureNotice(`${PHOTO_VARIANTS.find(photo => photo.key === variant)?.label ?? 'photo'} saved`)
  }, [captures])

  const copyCapture = useCallback(async (variant: CaptureVariant) => {
    if (!captures) return

    setSelectedCapture(variant)

    try {
      if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') {
        throw new Error('Image clipboard support is unavailable')
      }

      const blob = await dataUrlToBlob(captures[variant])
      await navigator.clipboard.write([
        new ClipboardItem({ [blob.type || 'image/png']: blob }),
      ])
      setCaptureNotice(`${PHOTO_VARIANTS.find(photo => photo.key === variant)?.label ?? 'photo'} copied`)
    } catch (error) {
      console.error('Sketch photo copy failed', error)
      setCaptureNotice('Image copy is not available in this browser')
    }
  }, [captures])

  const triggerCursorClick = useCallback(() => {
    if (isTouchDevice) return
    setCursorClicking(true)
    if (clickResetRef.current) {
      window.clearTimeout(clickResetRef.current)
    }
    clickResetRef.current = window.setTimeout(() => {
      setCursorClicking(false)
      clickResetRef.current = null
    }, 220)
  }, [isTouchDevice])

  const uiToggleLabel = uiHidden ? 'show ui' : 'hide ui'
  const allowNativeExploreCursor = interactionMode === 'explore' && !explorePointerLocked
  const helpText = interactionMode === 'explore'
    ? (isTouchDevice
        ? 'drag look · walk the field · tap sculpt to switch modes'
        : explorePointerLocked
          ? 'move mouse look · wasd walk · q/e turn · r/c rise-fall · tab switch modes · esc cursor'
          : 'cursor free · click field to look · tab switch modes')
    : sculptEnabled
      ? (isTouchDevice ? 'drag terrain · pinch zoom · tap explore to switch modes' : 'drag terrain · scroll zoom · q/e turn · r/c rise-fall · tab switch modes')
      : (isTouchDevice ? 'drag look · tap sculpt on to edit · tap explore to switch modes' : 'drag look · scroll zoom · q/e turn · r/c rise-fall · tab switch modes')

  return (
    <div
      ref={containerRef}
      role="application"
      aria-label="Interactive 3D sketchbook terrain"
      tabIndex={0}
      className={`sketchbook-scene sketchbook-scene--${interactionMode} ${allowNativeExploreCursor ? 'sketchbook-scene--cursor-free' : ''} ${visible ? 'sketchbook-scene--visible' : ''}`}
      onMouseMove={onMouseMove}
      onMouseLeave={onMouseLeave}
      onMouseDown={triggerCursorClick}
    >
      <SketchbookCanvas
        ref={canvasRef}
        interactionMode={interactionMode}
        onInteractionModeChange={setInteractionMode}
        sculptEnabled={sculptEnabled}
        onSculptEnabledChange={setSculptEnabled}
        explorePointerLocked={explorePointerLocked}
        onExplorePointerLockChange={setExplorePointerLocked}
        onCursorChange={setCursorState}
        onInteraction={spawnSplat}
        uiHidden={uiHidden}
        interactionBlocked={tutorialOpen}
      />

      <div className="sketch-ui-toggle">
        <button
          className="sketch-btn sketch-btn--hide-ui"
          onClick={() => setUiHidden(hidden => !hidden)}
          title={uiToggleLabel}
        >
          {uiToggleLabel}
        </button>
      </div>

      <button className={`sketch-btn sketch-back-btn ${uiHidden ? 'sketch-ui-hidden' : ''}`} onClick={onClose}>
        &larr; back to portfolio
      </button>

      <div className={`sketch-photo-stack sketch-ui-surface ${uiHidden ? 'sketch-photo-stack--hidden' : ''}`}>
        <button
          className="sketch-btn sketch-btn--guide"
          onClick={openTutorial}
          disabled={captureState === 'capturing'}
          title="Reopen the sketchbook tutorial"
        >
          guide
        </button>
        <button
          className="sketch-btn sketch-btn--photo"
          onClick={onCaptureRequest}
          disabled={captureState === 'capturing'}
          title="Capture the current view and a recommended angle"
        >
          {captureState === 'capturing' ? 'developing' : 'photo'}
        </button>
        <SketchCounter className="sketch-photo-stack__counter" />
      </div>

      <div className={`sketch-world-help sketch-ui-surface ${uiHidden ? 'sketch-world-help--hidden' : ''}`}>
        <span className="sketch-world-help__title">sketchbook</span>
        <span className="sketch-world-help__body">{helpText}</span>
      </div>

      {captureState !== 'idle' && (
        <div
          className={`sketch-capture-handoff sketch-capture-handoff--${captureState} ${captureStillImage ? 'sketch-capture-handoff--frozen' : 'sketch-capture-handoff--mask'}`}
          aria-hidden="true"
        >
          {captureStillImage && (
            <img
              className="sketch-capture-handoff__still"
              src={captureStillImage}
              alt=""
            />
          )}
          {captureState === 'capturing' && (
            <div className="sketch-capture-flash" />
          )}
        </div>
      )}

      {captureState === 'preview' && captures && (
        <>
          <button
            className="sketch-photo-sheet-backdrop"
            type="button"
            aria-label="Close sketch photos"
            onClick={closePreview}
          />
          <div className="sketch-photo-sheet-shell">
            <div ref={photoSheetRef} tabIndex={-1} className="sketch-photo-sheet" role="dialog" aria-modal="true" aria-labelledby="sketch-photo-title">
              <div className="sketch-photo-sheet__header">
                <div className="sketch-photo-sheet__copy">
                  <span className="sketch-photo-sheet__eyebrow">field photos</span>
                  <h2 id="sketch-photo-title" className="sketch-photo-sheet__title">Choose a frame to save or copy</h2>
                  <p className="sketch-photo-sheet__sub">Both shots are raw sketch renders without the UI overlay.</p>
                </div>
                <button className="sketch-btn" type="button" onClick={closePreview}>close</button>
              </div>

              <div className="sketch-photo-grid">
                {PHOTO_VARIANTS.map(photo => (
                  <article
                    key={photo.key}
                    className={`sketch-photo-card ${selectedCapture === photo.key ? 'sketch-photo-card--selected' : ''}`}
                    style={{ '--card-tilt': photo.tilt } as React.CSSProperties}
                  >
                    <button
                      type="button"
                      className="sketch-photo-card__frame"
                      onClick={() => setSelectedCapture(photo.key)}
                    >
                      <img
                        className="sketch-photo-card__image"
                        src={captures[photo.key]}
                        alt={`${photo.label} sketch capture`}
                      />
                    </button>
                    <div className="sketch-photo-card__meta">
                      <span className="sketch-photo-card__tag">{photo.tag}</span>
                      <h3 className="sketch-photo-card__title">{photo.label}</h3>
                      <p className="sketch-photo-card__note">{photo.note}</p>
                    </div>
                    <div className="sketch-photo-card__actions">
                      <button className="sketch-btn" type="button" onClick={() => saveCapture(photo.key)}>save</button>
                      <button className="sketch-btn" type="button" onClick={() => copyCapture(photo.key)}>copy</button>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          </div>
        </>
      )}

      {captureNotice && (
        <div className="sketch-photo-toast" role="status">
          {captureNotice}
        </div>
      )}

      {tutorialOpen && (
        <SketchbookTutorial onClose={closeTutorial} />
      )}

      {inkSplats.map(s => (
        <div
          key={s.id}
          className={`ink-splat ink-splat--${s.kind}`}
          style={{ left: s.x, top: s.y }}
        />
      ))}

      {/* Explore mode has no drawn cursor. It shows the system cursor or locks the pointer. */}
      {!isTouchDevice && interactionMode !== 'explore' && (
        <div
          ref={cursorRef}
          className={`sketch-cursor sketch-cursor--${cursorOverUi ? 'default' : cursorState} ${cursorClicking ? 'sketch-cursor--clicking' : ''}`}
          style={{ opacity: 0 }}
        >
          <div className="sketch-cursor__shape" />
        </div>
      )}
    </div>
  )
}
