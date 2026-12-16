import { useRef, useCallback, useEffect, useState } from 'react'
import SketchbookCanvas, {
  type SketchbookCanvasCaptureSet,
  type SketchbookCanvasHandle,
} from './SketchbookCanvas'
import type { SketchbookInteractionMode } from './sketchbookCamera.ts'
import type { AnimalInteractionKind, SketchCursorState } from './animals/AnimalInteraction'
import { postcard } from './postcard'
import { Pen } from './FieldArt'
import WorldAtlas from './WorldAtlas'
import { CAMPUS } from './campus/gate.ts'
import { activeWorld } from './terrainCache'
import { WORLDS, type World } from './worlds'
import SketchCounter from './SketchCounter'
import SketchbookTutorial from './SketchbookTutorial'
import SoundAsk from './SoundAsk'
import { onPaint } from './useAction.ts'
import { soundAsked } from './soundChoice.ts'
import { shutter } from './worldSignals.ts'
import useTouchDevice from '../../hooks/useTouchDevice'
import useDialogFocus from '../../hooks/useDialogFocus'

/** A frame that arrives later than this after the one before, in ms, was held up. */
const LATE_FRAME_MS = 40
/** This many frames in a row on time mean the scene can fade in. */
const SETTLED_FRAMES = 3
/** Longest time the entered scene stays veiled, in ms. */
const VEIL_LIMIT_MS = 1500

interface SketchbookSceneProps {
  onWorld: (world: World) => void
  entered: boolean
  onReady: () => void
  leaving: boolean
  onClose: () => void
  showTutorialOnStart?: boolean
}

type CaptureVariant = 'current' | 'recommended'

const PHOTO_VARIANTS = [
  { key: 'current', label: 'Your view', tilt: '-1.3deg' },
  { key: 'recommended', label: 'Across the valley', tilt: '1.5deg' },
] as const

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
  leaving,
  onWorld,
  entered,
  onReady,
  onClose,
  showTutorialOnStart = false,
}: SketchbookSceneProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const selectedPrint = useRef<HTMLImageElement>(null)
  const photoSheetRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<SketchbookCanvasHandle | null>(null)
  const [interactionMode, setInteractionMode] = useState<SketchbookInteractionMode>('sculpt')
  const [cursorState, setCursorState] = useState<SketchCursorState>('default')
  const [atlas, setAtlas] = useState(false)
  const closeAtlas = useCallback(() => setAtlas(false), [])
  const [tutorialOpen, setTutorialOpen] = useState(showTutorialOnStart)
  // A visitor with no saved sound choice is asked once, before the field guide opens.
  const [soundAsk, setSoundAsk] = useState(() => !soundAsked())
  const closeSoundAsk = useCallback(() => setSoundAsk(false), [])

  // Entering mounts the first dialog, starts the panels' arrival, and starts the sound, and on a first visit the
  // GPU builds pipelines for what it has not drawn before. No frame is presented while that happens. The scene
  // therefore stays veiled, drawn at an opacity too low to see, until frames arrive on time again, and then
  // fades in.
  const [veiled, setVeiled] = useState(true)
  useEffect(() => {
    if (!entered || !veiled) return
    const started = performance.now()
    let last = 0
    let onTime = 0
    let request = requestAnimationFrame(function settle(now) {
      onTime = last && now - last < LATE_FRAME_MS ? onTime + 1 : 0
      last = now
      if (onTime >= SETTLED_FRAMES || now - started > VEIL_LIMIT_MS) setVeiled(false)
      else request = requestAnimationFrame(settle)
    })
    return () => cancelAnimationFrame(request)
  }, [entered, veiled])
  const [inkSplats, setInkSplats] = useState<{ id: number; x: number; y: number; kind: AnimalInteractionKind }[]>([])
  const splatIdRef = useRef(0)
  const [uiHidden, setUiHidden] = useState(false)
  const [captureState, setCaptureState] = useState<'idle' | 'capturing' | 'preview'>('idle')
  const [captures, setCaptures] = useState<SketchbookCanvasCaptureSet | null>(null)
  const [captureStillImage, setCaptureStillImage] = useState<string | null>(null)
  const [selectedCapture, setSelectedCapture] = useState<CaptureVariant>('current')
  const [captureNotice, setCaptureNotice] = useState('')
  const [sculptEnabled, setSculptEnabled] = useState(true)
  const [explorePointerLocked, setExplorePointerLocked] = useState(false)
  const isTouchDevice = useTouchDevice()
  // A laptop with a touch screen counts as a touch device, so the help line follows the pointer last used.
  const [touchInput, setTouchInput] = useState(isTouchDevice)
  useEffect(() => {
    const scene = containerRef.current
    if (!scene) return undefined
    let lastWasTouch = isTouchDevice
    const notePointer = (event: PointerEvent) => {
      const touch = event.pointerType === 'touch'
      if (touch === lastWasTouch) return
      lastWasTouch = touch
      setTouchInput(touch)
    }
    scene.addEventListener('pointerdown', notePointer, true)
    scene.addEventListener('pointermove', notePointer, true)
    return () => {
      scene.removeEventListener('pointerdown', notePointer, true)
      scene.removeEventListener('pointermove', notePointer, true)
    }
  }, [isTouchDevice])

  // A click with a mouse or a finger leaves focus on the button, where Space would press it again instead of
  // jumping or turning the camera. Focus goes back to the scene. A button pressed from the keyboard keeps it,
  // and so does a button in a dialog.
  useEffect(() => {
    const scene = containerRef.current
    if (!scene || interactionMode === 'ridge') return undefined
    const returnFocusToWorld = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target : null
      if (!event.detail || !target?.closest('button') || target.closest('.sketch-modal')) return
      scene.focus({ preventScroll: true })
    }
    scene.addEventListener('click', returnFocusToWorld)
    return () => scene.removeEventListener('click', returnFocusToWorld)
  }, [interactionMode])
  // Entering explore from the keyboard does the same, so the walker has every key from the first step.
  useEffect(() => {
    const scene = containerRef.current
    const focused = document.activeElement
    if (interactionMode !== 'explore' || !(focused instanceof HTMLButtonElement)) return
    if (scene?.contains(focused) && !focused.closest('.sketch-modal')) scene.focus({ preventScroll: true })
  }, [interactionMode])

  const spawnSplat = useCallback((kind: AnimalInteractionKind, x: number, y: number) => {
    const id = splatIdRef.current++
    setInkSplats(prev => [...prev, { id, x, y, kind }])
    setTimeout(() => {
      setInkSplats(prev => prev.filter(s => s.id !== id))
    }, 900)
  }, [])

  useEffect(() => {
    if (entered && !tutorialOpen && !soundAsk && captureState === 'idle'
      && !containerRef.current?.contains(document.activeElement)) {
      containerRef.current?.focus({ preventScroll: true })
    }
  }, [entered, tutorialOpen, soundAsk, captureState])

  useEffect(() => {
    if (!captureNotice) return undefined
    const timeout = window.setTimeout(() => setCaptureNotice(''), 2400)
    return () => window.clearTimeout(timeout)
  }, [captureNotice])

  // Animals can only be grabbed while sculpting is on, so any other mode resets the cursor shape.
  useEffect(() => {
    if (interactionMode === 'sculpt' && sculptEnabled) return
    setCursorState('default')
  }, [interactionMode, sculptEnabled])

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
    // The soundscape plays the click of the shutter.
    shutter()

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

  // Painting at the easel in the world takes the same photos as the Photo button.
  useEffect(() => onPaint(() => {
    if (captureState !== 'idle' || !canvasRef.current) return false
    void onCaptureRequest()
    return true
  }), [captureState, onCaptureRequest])

  const saveCapture = useCallback((variant: CaptureVariant, framed = false) => {
    if (!captures) return

    setSelectedCapture(variant)
    const link = document.createElement('a')
    link.href = captures[variant]
    link.download = createCaptureFilename(variant)
    if (framed) {
      const photo = selectedPrint.current
      try {
        if (!photo) throw new Error('Print unavailable')
        const title = variant === 'recommended' ? 'Across the valley' : captures.place
        link.href = postcard(photo, title[0].toUpperCase() + title.slice(1), captures.ridge)
        link.download = link.download.replace(variant, 'postcard')
      } catch {
        setCaptureNotice('Couldn’t frame this photo. Try Save instead.')
        return
      }
    }
    document.body.appendChild(link)
    link.click()
    link.remove()
    setCaptureNotice(framed ? 'Postcard saved' : `${PHOTO_VARIANTS.find(photo => photo.key === variant)?.label ?? 'photo'} saved`)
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
      setCaptureNotice('This browser can’t copy images. Use save instead.')
    }
  }, [captures])

  const uiToggleLabel = uiHidden ? 'Show tools' : 'Hide tools'
  // The help line names the controls of the current mode for the pointer in use. An entry is a key or gesture
  // with what it does, or a short sentence.
  const campus = activeWorld().kind === CAMPUS
  const helpItems: ([string, string] | string)[] = interactionMode === 'explore'
    ? (touchInput ? ['Hold to walk', 'Drag to steer', 'Tap Jump to hop', 'Tap the prompt to use things']
      : explorePointerLocked
        ? [['WASD', 'walk'], ['Shift', 'run'], ['Space', 'jump'], ['E', 'use'], ['F', 'whistle'], ['Esc', 'release']]
        : [['Click', 'look'], ['WASD', 'walk'], ['Shift', 'run'], ['Space', 'jump'], ['E', 'use'], ['F', 'whistle'], ['M', 'switch']])
    : touchInput
      ? (sculptEnabled ? [campus ? 'Drag on a lawn' : 'Drag to sculpt', 'Two fingers to turn and zoom'] : ['Drag to look', 'Pinch to zoom'])
      : sculptEnabled
        ? [['Drag', campus ? 'shape lawns' : 'sculpt'], ['1 to 5', 'brush'], ['Right drag', 'turn'], ['Scroll', 'zoom'], ['WASD', 'move']]
        : [['Drag', 'turn'], ['Scroll', 'zoom'], ['WASD', 'move'], ['R / C', 'height'], ['M', 'switch']]

  return (
    <div
      ref={containerRef}
      role="application"
      aria-label="Interactive 3D sketchbook terrain"
      inert={!entered || leaving}
      tabIndex={-1}
      data-cursor={cursorState}
      data-reading={tutorialOpen || soundAsk || atlas || undefined}
      className={`sketchbook-scene sketchbook-scene--${interactionMode} ${entered ? 'sketchbook-scene--visible' : ''}`}
      data-veiled={veiled || undefined}
    >
      <SketchbookCanvas
        ref={canvasRef}
        onReady={onReady}
        entered={entered}
        leaving={leaving}
        interactionMode={interactionMode}
        onInteractionModeChange={setInteractionMode}
        capturing={captureState === 'capturing'}
        sculptEnabled={sculptEnabled}
        onSculptEnabledChange={setSculptEnabled}
        onExplorePointerLockChange={setExplorePointerLocked}
        onCursorChange={setCursorState}
        onInteraction={spawnSplat}
        uiHidden={uiHidden}
        interactionBlocked={!entered || leaving || atlas || tutorialOpen || soundAsk || captureState === 'preview'}
      />

      <button className="sketch-btn sketch-ui-surface sketch-atlas" hidden={uiHidden || interactionMode === 'ridge'}
        aria-label="Worlds" title="Worlds" onClick={() => setAtlas(true)}>
        <Pen name="map"/> <span>{WORLDS[activeWorld().kind].name}</span>
      </button>
      {atlas && <WorldAtlas close={closeAtlas} onWorld={onWorld}/>}
      <button className="sketch-btn sketch-ui-toggle" aria-label={uiToggleLabel}
        onClick={() => setUiHidden(hidden => !hidden)} title={uiToggleLabel}>
        <Pen name={uiHidden ? 'show' : 'hide'}/>
      </button>
      <button className="sketch-btn sketch-back-btn" aria-label="Back to portfolio" hidden={uiHidden} onClick={onClose}>
        <Pen name="back"/> <span>Portfolio</span>
      </button>
      <div className="sketch-photo-stack sketch-ui-surface" hidden={uiHidden}>
        <button className="sketch-btn" onClick={openTutorial} disabled={captureState === 'capturing'}>
          <Pen name="book"/> Guide
        </button>
        <button hidden={interactionMode === 'ridge'} className="sketch-btn" onClick={onCaptureRequest} disabled={captureState === 'capturing'}>
          <Pen name="camera"/> {captureState === 'capturing' ? 'Printing…' : 'Photo'}
        </button>
        <SketchCounter />
      </div>
      <p className="sketch-world-help" hidden={uiHidden || interactionMode === 'ridge'}>
        {helpItems.map(item => typeof item === 'string'
          ? <span key={item} className="sketch-help-item">{item}</span>
          : <span key={item[0]} className="sketch-help-item"><b>{item[0]}</b> {item[1]}</span>)}
      </p>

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
        <div className="sketch-modal sketch-photo-sheet-shell">
          <button className="sketch-photo-scrim" type="button" tabIndex={-1} aria-label="Dismiss preview" onClick={closePreview} />
          <div ref={photoSheetRef} tabIndex={-1} className="sketch-photo-sheet" role="dialog" aria-modal="true" aria-labelledby="sketch-photo-title">
            <header>
              <h2 id="sketch-photo-title">Field photos</h2>
              <button className="sketch-btn sketch-dismiss" type="button" aria-label="Close photos" onClick={closePreview}><Pen name="close"/></button>
            </header>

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
                    aria-pressed={selectedCapture === photo.key}
                    onClick={() => setSelectedCapture(photo.key)}
                  >
                    <img
                      ref={selectedCapture === photo.key ? selectedPrint : undefined}
                      className="sketch-photo-card__image"
                      src={captures[photo.key]}
                      alt={`${photo.label} sketch capture`}
                    />
                  </button>
                  <div className="sketch-photo-card__meta">
                    <h3 className="sketch-photo-card__title">{photo.label}</h3>
                  </div>
                  <div className="sketch-photo-card__actions">
                    <button className="sketch-btn" type="button" onClick={() => saveCapture(photo.key)}><Pen name="save"/> Save</button>
                    <button className="sketch-btn" type="button" onClick={() => copyCapture(photo.key)}><Pen name="copy"/> Copy</button>
                  </div>
                </article>
              ))}
            </div>
            <button className="sketch-btn sketch-btn--active sketch-postcard" type="button"
              onClick={() => saveCapture(selectedCapture, true)}>
              <Pen name="save"/> Save selected as postcard
            </button>
          </div>
        </div>
      )}

      {captureNotice && (
        <div className="sketch-photo-toast" role="status">
          {captureNotice}
        </div>
      )}


      {entered && soundAsk && (
        <SoundAsk onAnswer={closeSoundAsk} />
      )}

      {entered && tutorialOpen && !soundAsk && (
        <SketchbookTutorial campus={campus} onClose={closeTutorial} />
      )}

      {inkSplats.map(s => (
        <div
          key={s.id}
          className={`ink-splat ink-splat--${s.kind}`}
          style={{ left: s.x, top: s.y }}
        />
      ))}

    </div>
  )
}
