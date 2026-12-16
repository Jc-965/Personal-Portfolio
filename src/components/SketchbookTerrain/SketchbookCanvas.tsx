import { useMemo, useRef, useEffect, useState, useCallback, useImperativeHandle, type CSSProperties, type Dispatch, type Ref, type SetStateAction } from 'react'
import { Canvas } from '@react-three/fiber'
import * as THREE from 'three'
import Ridgeline from './Ridgeline'
import Soundscape from './Soundscape'
import TrailMap from './TrailMap'
import { readRidge } from '../ridgeProfile'
import { Pen } from './FieldArt'
import { placePines } from './placement.ts'
import Terrain from './Terrain'
import TerrainPopulation from './TerrainPopulation'
import Water from './Water'
import Backcountry from './Backcountry'
import SkyDome from './SkyDome'
import SceneLight from './SceneLight'
import Motes from './Motes'
import Environment from './Environment'
import SketchPostProcessing from './SketchPostProcessing'
import CameraController from './CameraController'
import FieldPlay from './FieldPlay'
import UsePrompt from './UsePrompt'
import AnimalInteraction, { type AnimalInteractionKind, type SketchCursorState } from './animals/AnimalInteraction'
import { activeWorld, groundHeight, worldLayout } from './terrainCache.ts'
import { campusFor } from './campus/gate.ts'
import { footings } from './worldLayout.ts'
import { regionObstacles } from './region.ts'
import useIsPhone from '../../hooks/useIsPhone'
import useTouchDevice from '../../hooks/useTouchDevice'
import { useTerrainDeformation, DEFAULT_DECAY_AMOUNT } from './useTerrainDeformation'
import { BRUSH_MODES, RIDGE_Z, summitX, summitY, type BrushMode } from './terrainDeformation.ts'
import { useSketchbookInput } from './useSketchbookInput'
import { signals, whistle } from './worldSignals.ts'
import {
  BRUSH_RADIUS_MAX,
  BRUSH_RADIUS_MIN,
  DEFAULT_BRUSH_RADIUS,
  WHISTLE_INTERVAL_MS,
  clampBrushRadius,
  isApplePlatform,
} from './controls.ts'
import '../../styles/sketchbook-controls.css'
import {
  EXPLORE_PERCHES,
  EXPLORE_MARGIN,
  SURVEY_VIEWS,
  clampTerrainBounds,
  createExploreState,
  type CameraOverride,
  type SketchbookInteractionMode,
} from './sketchbookCamera.ts'
import {
  collectSceneSubjects,
  getRecommendedCaptureView,
} from './scenicViews.ts'

// Budget the whole fullscreen image, including the ink pass. UI remains native.
function pixelRatio(isMobile: boolean) {
  const pixels = window.innerWidth * window.innerHeight
  const budget = isMobile ? 780_000 : 3_200_000
  return Math.min(window.devicePixelRatio || 1, isMobile ? 1.35 : 1.6, Math.sqrt(budget / pixels))
}

export interface SketchbookCanvasCaptureSet {
  current: string
  recommended: string
  place: string
  ridge: number[] | null
}

interface SketchbookCanvasCaptureOptions {
  /** Called with the first photo as soon as it is taken, before the recommended angle is rendered. */
  onCurrentCaptured?: (current: string) => void
}

export interface SketchbookCanvasHandle {
  /** Resolves with PNG data URLs of the current view and of the recommended angle. */
  capturePhotos: (options?: SketchbookCanvasCaptureOptions) => Promise<SketchbookCanvasCaptureSet>
}

interface SketchbookCanvasProps {
  onReady: () => void
  /** The opening drawing has finished and the world is on screen. */
  entered: boolean
  leaving: boolean
  capturing: boolean
  ref: Ref<SketchbookCanvasHandle>
  interactionMode: SketchbookInteractionMode
  onInteractionModeChange: Dispatch<SetStateAction<SketchbookInteractionMode>>
  sculptEnabled: boolean
  onSculptEnabledChange: Dispatch<SetStateAction<boolean>>
  onExplorePointerLockChange: (locked: boolean) => void
  onCursorChange: (state: SketchCursorState) => void
  onInteraction: (kind: AnimalInteractionKind, x: number, y: number) => void
  uiHidden: boolean
  /** True while a dialog covers the scene. */
  interactionBlocked: boolean
}

const waitForAnimationFrames = async (count: number) => {
  for (let i = 0; i < count; i += 1) {
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
  }
}

const LAWN_BRUSHES: BrushMode[] = ['raise', 'lower', 'flatten', 'smooth', 'restore']

// The name of each brush in the sculpt panel, and the tooltip that says what it does.
const BRUSH_LABELS: Record<BrushMode, string> = {
  raise: 'raise',
  lower: 'dig',
  flatten: 'flatten',
  smooth: 'smooth',
  noise: 'roughen',
  restore: 'restore',
}

const BRUSH_HINTS: Record<BrushMode, string> = {
  raise: 'Raise the land',
  lower: 'Dig into the land',
  flatten: 'Level the land to the height under the brush',
  smooth: 'Soften sharp edges',
  noise: 'Add crags and terraces',
  restore: 'Brush the lawn back to its original slope',
}
const LAWN_LABELS = { ...BRUSH_LABELS, raise: 'mound', lower: 'hollow', flatten: 'level' }

function WhistleIcon() {
  return (
    <svg className="field-pen" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2 9h13a6 6 0 1 1-6 6v-2H2ZM11.5 9v3M18 5l1-2.5M21.5 8l2-1.5" />
    </svg>
  )
}

const describeBrushStrength = (value: number) => {
  if (value < 0.18) return 'fine'
  if (value < 0.36) return 'light'
  if (value < 0.62) return 'bold'
  return 'heavy'
}

const describeDecayAmount = (value: number) => {
  if (value < 0.16) return 'slow'
  if (value < 0.38) return 'gentle'
  if (value < 0.62) return 'steady'
  return 'quick'
}

/**
 * The WebGL scene and the control panel that floats over it. The interaction mode is owned by SketchbookScene,
 * which also styles the rest of the interface from it. Camera, brush, and view settings are local.
 */
export default function SketchbookCanvas({
  onReady,
  entered,
  leaving,
  capturing,
  ref,
  interactionMode,
  onInteractionModeChange,
  sculptEnabled,
  onSculptEnabledChange,
  onExplorePointerLockChange,
  onCursorChange,
  onInteraction,
  uiHidden,
  interactionBlocked,
}: SketchbookCanvasProps) {
  const focus = useRef<THREE.Vector3 | THREE.Mesh | null>(null)
  const photo = useRef<((canvas: HTMLCanvasElement) => void) | null>(null)
  const cameraRef = useRef<THREE.Camera | null>(null)
  const cameraOverrideRef = useRef<CameraOverride | null>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const animalsRef = useRef<THREE.Group | null>(null)
  const carriedRef = useRef<THREE.Mesh | null>(null)
  const isPhone = useIsPhone()
  const isTouchDevice = useTouchDevice()
  const isMobile = isPhone || isTouchDevice
  const [scale, setScale] = useState(1)
  const [dpr, setDpr] = useState(() => pixelRatio(isMobile))
  useEffect(() => {
    const resize = () => setDpr(pixelRatio(isMobile))
    resize()
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [isMobile])
  const trees = useMemo(() => placePines(isMobile), [isMobile])
  // The campus world brings its own scene, walls, and plan. It is undefined in every other world.
  const campus = campusFor(activeWorld())
  // The walker slides around the trunks and around the solid pieces of every landmark.
  const obstacles = useMemo(() => [
    ...trees,
    ...worldLayout().sites.flatMap(footings).map(({ x, z, radius }) => ({ position: { x, z }, radius })),
    ...regionObstacles(isMobile),
    ...(campus?.obstacles(isMobile) ?? []),
  ], [trees, isMobile, campus])
  const [viewIndex, setViewIndex] = useState(0)
  const [perchIndex, setPerchIndex] = useState(0)
  const brushes = campus ? LAWN_BRUSHES : BRUSH_MODES
  const [brushMode, setBrushMode] = useState<BrushMode>('raise')
  const [brushStrength, setBrushStrength] = useState(0.2)
  const marker = useRef<SVGGElement>(null)
  const [radius, setRadius] = useState(campus ? 5 : DEFAULT_BRUSH_RADIUS)
  const [ridge, setRidge] = useState(readRidge)
  // The melody is raised as a ridge on the land, except on the campus, where it would run through buildings.
  const raised = campus ? null : ridge
  const summit = raised && summitX(raised)
  const [decayEnabled, setDecayEnabled] = useState(false)
  const [decayAmount, setDecayAmount] = useState(DEFAULT_DECAY_AMOUNT * 0.7)
  const { deformation, available, restore } = useTerrainDeformation({
    decayEnabled, decayAmount, ridge: interactionMode === 'ridge' ? null : raised,
  })
  // Counts the whistles. The note drawn over the scene is shown while it is above zero.
  const [whistleNote, setWhistleNote] = useState(0)
  const lastWhistle = useRef(-WHISTLE_INTERVAL_MS)
  // Goes up each time the walker is placed at a perch, so the camera cuts there instead of gliding.
  const exploreSnapRef = useRef(0)

  const blowWhistle = useCallback(() => {
    const now = performance.now()
    if (now - lastWhistle.current < WHISTLE_INTERVAL_MS) return
    lastWhistle.current = now
    whistle()
    setWhistleNote(count => count + 1)
  }, [])
  useEffect(() => {
    if (!whistleNote) return undefined
    const timer = window.setTimeout(() => setWhistleNote(0), 1100)
    return () => window.clearTimeout(timer)
  }, [whistleNote])

  const input = useSketchbookInput({
    containerRef,
    carriedRef,
    interactionMode,
    sculptEnabled,
    interactionBlocked: interactionBlocked || capturing,
    commands: {
      toggleMode: () => onInteractionModeChange(mode => (mode === 'sculpt' ? 'explore' : mode === 'explore' ? 'ridge' : 'sculpt')),
      pickBrush: index => { if (brushes[index]) setBrushMode(brushes[index]) },
      resizeBrush: steps => setRadius(size => clampBrushRadius(size + steps)),
      undo: () => restore('undo'),
      redo: () => restore('redo'),
      whistle: blowWhistle,
    },
    onExplorePointerLockChange,
    onCursorChange,
  })
  const { releasePointer, onSliderPointerDown, onSliderPointerEnd, exploreStateRef, keysRef, jumpRef } = input

  // The frame loop stops under a dialog and during a photo, so the walker is reported as standing still.
  useEffect(() => {
    if (interactionBlocked || capturing) signals.walkSpeed = 0
  }, [interactionBlocked, capturing])

  const sampleTerrainHeight = useCallback((x: number, z: number) => {
    const sampleX = clampTerrainBounds(x, EXPLORE_MARGIN)
    const sampleZ = clampTerrainBounds(z, EXPLORE_MARGIN)
    return Math.max(-.55, groundHeight(sampleX, sampleZ) + deformation.getDeformOffset(sampleX, sampleZ))
  }, [deformation])

  // The ground with no floor at the water level, which tells the canoe and the paper boats how deep the water is.
  const bedHeight = useCallback((x: number, z: number) => groundHeight(x, z) + deformation.getDeformOffset(x, z), [deformation])

  const cycleView = useCallback(() => {
    setViewIndex(index => (index + 1) % SURVEY_VIEWS.length)
  }, [])
  const visit = useCallback((index: number, peak: number | null = summit) => {
    const state = exploreStateRef.current
    if (index === EXPLORE_PERCHES.length && peak !== null) {
      // Start on the highest note, looking down the longer side of the ridge.
      Object.assign(state, { x: peak, z: RIDGE_Z, yaw: peak > 0 ? -1.83 : 1.83, pitch: -.32, elevationOffset: 1, perchIndex: index })
    } else {
      Object.assign(state, createExploreState(EXPLORE_PERCHES[index] ? index : 0))
    }
    exploreSnapRef.current++
    setPerchIndex(state.perchIndex)
    onInteractionModeChange('explore')
  }, [exploreStateRef, onInteractionModeChange, summit])
  const perchCount = EXPLORE_PERCHES.length + Number(!!raised)
  const cyclePerch = useCallback(() => {
    visit((exploreStateRef.current.perchIndex + 1) % perchCount)
  }, [exploreStateRef, perchCount, visit])
  const activateSculptMode = useCallback(() => {
    releasePointer()
    onSculptEnabledChange(true)
    onInteractionModeChange('sculpt')
    if (document.pointerLockElement === containerRef.current) {
      document.exitPointerLock()
    }
  }, [onInteractionModeChange, onSculptEnabledChange, releasePointer])

  const takePhoto = () => new Promise<string>((resolve, reject) => {
    photo.current = canvas => {
      try { resolve(canvas.toDataURL('image/png')) } catch (error) { reject(error) }
    }
  })

  const viewName = SURVEY_VIEWS[viewIndex % SURVEY_VIEWS.length].name
  const perch = EXPLORE_PERCHES[perchIndex] ?? { label: 'your ridge' }
  const place = interactionMode === 'explore' ? perch.label : viewName

  useImperativeHandle(ref, () => ({
    capturePhotos: async (options) => {
      const camera = cameraRef.current

      await waitForAnimationFrames(2)
      const current = await takePhoto()
      options?.onCurrentCaptured?.(current)
      await waitForAnimationFrames(2)

      let recommended = current
      try {
        cameraOverrideRef.current = getRecommendedCaptureView(
          camera, collectSceneSubjects(animalsRef.current), sampleTerrainHeight,
          focus.current instanceof THREE.Mesh ? focus.current.position : focus.current,
        )
        await waitForAnimationFrames(3)
        recommended = await takePhoto()
      } finally {
        cameraOverrideRef.current = null
        await waitForAnimationFrames(2)
      }

      return { current, recommended, place, ridge }
    },
  }), [sampleTerrainHeight, place, ridge])

  const brushDescriptor = describeBrushStrength(brushStrength)
  const decayDescriptor = describeDecayAmount(decayAmount)
  const sizeSliderStyle = {
    '--sketch-slider-fill': `${(radius - BRUSH_RADIUS_MIN) / (BRUSH_RADIUS_MAX - BRUSH_RADIUS_MIN) * 100}%`,
  } as CSSProperties
  const brushSliderStyle = { '--sketch-slider-fill': `${brushStrength * 100}%` } as CSSProperties
  const decaySliderStyle = { '--sketch-slider-fill': `${decayAmount * 100}%` } as CSSProperties
  const commandKey = isApplePlatform() ? 'Cmd' : 'Ctrl'
  // Every slider releases the brush while it is dragged.
  const sliderGuards = {
    onPointerDown: onSliderPointerDown,
    onPointerUp: onSliderPointerEnd,
    onPointerCancel: onSliderPointerEnd,
    onLostPointerCapture: onSliderPointerEnd,
  }

  return (
    <>
    <div ref={containerRef} onContextMenu={e => e.preventDefault()} className={`sketchbook-canvas-wrapper sketchbook-canvas-wrapper--${interactionMode}`}>
      <Canvas
        dpr={dpr * scale}
        gl={{ antialias: false, powerPreference: 'high-performance', alpha: false }}
        camera={{ position: [0, 10, 30], fov: 62, near: 0.1, far: 520 }}
        frameloop={leaving ? 'never' : 'demand'}
        onCreated={({ camera }) => {
          cameraRef.current = camera
        }}
      >
        <SceneLight />
        <SkyDome isMobile={isMobile} />
        <Backcountry/>
        <Water/>
        <Motes isMobile={isMobile} />
        <Environment isMobile={isMobile} deformation={deformation} trees={trees} />
        {campus && <campus.Scene isMobile={isMobile} trees={trees} revision={deformation.revision} getDeformOffset={deformation.getDeformOffset} />}

        <CameraController
          gyroRef={input.gyroRef}
          keysRef={input.keysRef}
          surveyOrbitRef={input.surveyOrbitRef}
          cameraOverrideRef={cameraOverrideRef}
          exploreStateRef={exploreStateRef}
          exploreSnapRef={exploreSnapRef}
          jumpRef={jumpRef}
          trees={obstacles}
          sampleTerrainHeight={sampleTerrainHeight}
          bedHeight={bedHeight}
          interactionMode={interactionMode}
          isMobile={isMobile}
          viewIndex={viewIndex}
          zoomRef={input.zoomRef}
          markerRef={marker}
        />
        <Terrain
          focus={focus}
          trees={trees}
          isMobile={isMobile}
          pointerRef={input.pointerRef}
          heightAt={sampleTerrainHeight}
          brushEnabled={!capturing && !interactionBlocked && interactionMode === 'sculpt' && sculptEnabled}
          brushActiveRef={input.brushActiveRef}
          brushMode={brushMode}
          radius={radius}
          brushStrength={brushStrength}
          deformation={deformation}
        />
        <TerrainPopulation
          trees={trees}
          isMobile={isMobile}
          animalsRef={animalsRef}
          carriedRef={carriedRef}
          revision={deformation.revision}
          getDeformOffset={deformation.getDeformOffset}
        />
        <AnimalInteraction
          focus={focus}
          enabled={!interactionBlocked && interactionMode === 'sculpt' && sculptEnabled}
          animalsRef={animalsRef}
          heightAt={sampleTerrainHeight}
          eventTargetRef={containerRef}
          pointerRef={input.pointerRef}
          carriedRef={carriedRef}
          onCursorChange={onCursorChange}
          onInteraction={onInteraction}
        />
        <FieldPlay active={interactionMode === 'explore' && !interactionBlocked && !capturing}
          useAtRef={input.useAtRef} bed={bedHeight} />

        <SketchPostProcessing onReady={onReady} photo={photo} paused={interactionBlocked || interactionMode === 'ridge'}
          onScale={setScale} samples={2} />
      </Canvas>

      <Soundscape camera={cameraRef} animals={animalsRef} sample={sampleTerrainHeight}
        paused={!entered || leaving || interactionMode === 'ridge'} hidden={uiHidden || interactionMode === 'ridge'}/>
      {!uiHidden && (
        <div className="sketch-mode-switch sketch-mode-switch--floating sketch-ui-surface">
          <button
            className={`sketch-btn sketch-mode-switch__btn ${interactionMode === 'explore' ? 'sketch-btn--active' : ''}`}
            onClick={() => onInteractionModeChange('explore')}
            aria-pressed={interactionMode === 'explore'}
          >
            <Pen name="compass"/> Explore
          </button>
          <button
            className={`sketch-btn sketch-mode-switch__btn ${interactionMode === 'sculpt' ? 'sketch-btn--active' : ''}`}
            onClick={activateSculptMode}
            aria-pressed={interactionMode === 'sculpt'}
          >
            <Pen name="pencil"/> Sculpt
          </button>
          <button className={'sketch-btn sketch-mode-switch__btn' + (interactionMode === 'ridge' ? ' sketch-btn--active' : '')}
            onClick={() => onInteractionModeChange('ridge')} aria-pressed={interactionMode === 'ridge'}>
            <Pen name="music"/> Ridgeline
          </button>
        </div>
      )}

      {interactionMode === 'explore' && !uiHidden && (
        <TrailMap sample={sampleTerrainHeight} marker={marker} onVisit={visit} summit={summit}/>
      )}
      {interactionMode !== 'ridge' && <div
        inert={uiHidden}
        className={`sketch-side-panel sketch-side-panel--${interactionMode} sketch-ui-surface ${uiHidden ? 'sketch-side-panel--hidden' : ''}`}
      >
        {interactionMode === 'explore' ? (
          <div className="sketch-side-panel__section sketch-side-panel__section--explore">
            <button
              className="sketch-btn sketch-side-panel__wide-btn sketch-side-panel__wide-btn--explore"
              title="Change perch"
              onClick={cyclePerch}
            >
              <Pen name="compass"/> {perch.label} <Pen name="swap"/>
            </button>
            {isTouchDevice && (
              <div className="sketch-move-row">
                <button
                  className="sketch-btn sketch-walk"
                  onPointerDown={event => {
                    event.currentTarget.setPointerCapture(event.pointerId)
                    keysRef.current.add('walk')
                  }}
                  onLostPointerCapture={() => keysRef.current.delete('walk')}
                  onContextMenu={event => event.preventDefault()}
                >
                  <Pen name="move"/> Hold to walk
                </button>
                {/* The press itself jumps, so the hop is not delayed until the finger lifts. A click with no
                    pointer comes from the keyboard. */}
                <button
                  className="sketch-btn sketch-jump"
                  onPointerDown={() => { jumpRef.current = performance.now() }}
                  onClick={event => { if (!event.detail) jumpRef.current = performance.now() }}
                  onContextMenu={event => event.preventDefault()}
                >
                  Jump
                </button>
                <button className="sketch-btn sketch-whistle" aria-label="Whistle" title="Whistle" onClick={blowWhistle}>
                  <WhistleIcon/>
                </button>
              </div>
            )}
          </div>
        ) : (
          <>
            <div className="sketch-side-panel__section sketch-side-panel__section--survey">
              <button
                className="sketch-btn sketch-side-panel__wide-btn sketch-side-panel__wide-btn--survey"
                title="Change viewpoint"
                onClick={cycleView}
              >
                <Pen name="mountain"/> {viewName} <Pen name="swap"/>
              </button>
            </div>

            {isTouchDevice && <div className="sketch-side-panel__section">
              <button
                className="sketch-btn sketch-side-panel__wide-btn"
                title={sculptEnabled ? 'Switch to looking around' : 'Return to the brush'}
                onClick={() => onSculptEnabledChange(enabled => !enabled)}
              >
                <Pen name={sculptEnabled ? 'hand' : 'pencil'}/> {sculptEnabled ? 'Look' : 'Brush'}
              </button>
            </div>}

            {sculptEnabled && (
              <>
                <div className="sketch-side-panel__section sketch-brushes" role="group" aria-label="Brush">
                  {brushes.map((mode, index) => (
                    <button
                      key={mode}
                      className={`sketch-btn sketch-brush ${brushMode === mode ? 'sketch-btn--active' : ''}`}
                      aria-pressed={brushMode === mode}
                      title={`${BRUSH_HINTS[mode]} (${index + 1})`}
                      onClick={() => setBrushMode(mode)}
                    >
                      {campus ? LAWN_LABELS[mode] : BRUSH_LABELS[mode]}
                    </button>
                  ))}
                </div>

                <div className="sketch-side-panel__section sketch-tool-row">
                  <button className="sketch-btn" title={`Undo (${commandKey} Z)`} disabled={!available.undo}
                    onClick={() => restore('undo')}>Undo</button>
                  <button className="sketch-btn" title={`Redo (Shift ${commandKey} Z)`} disabled={!available.redo}
                    onClick={() => restore('redo')}>Redo</button>
                  <button
                    className={`sketch-btn sketch-btn--brush-toggle ${decayEnabled ? 'sketch-btn--active' : ''}`}
                    title="Let sculpted hills settle back over time"
                    aria-pressed={decayEnabled}
                    onClick={() => setDecayEnabled(enabled => !enabled)}
                  >
                    <Pen name="time"/> {decayEnabled ? 'Decay on' : 'Decay off'}
                  </button>
                </div>
                <div className="sketch-side-panel__section sketch-side-panel__section--sliders">
                  <label className="sketch-slider-control" style={sizeSliderStyle} title="Brush size ([ and ])" {...sliderGuards}>
                    <span className="sketch-slider-control__meta">
                      <span>Size</span><span className="sketch-slider-control__value">{radius}</span>
                    </span>
                    <input type="range" className="sketch-slider-control__input" aria-label="Brush size"
                      min={BRUSH_RADIUS_MIN} max={BRUSH_RADIUS_MAX} value={radius}
                      onChange={e => setRadius(clampBrushRadius(e.target.valueAsNumber))}/>
                  </label>
                  <div className="sketch-slider-control" style={brushSliderStyle} {...sliderGuards}>
                    <div className="sketch-slider-control__meta">
                      <span className="sketch-slider-control__name">strength</span>
                      <span className="sketch-slider-control__value">{brushDescriptor}</span>
                    </div>
                    <input
                      type="range"
                      className="sketch-brush-slider sketch-slider-control__input"
                      aria-label="Brush strength"
                      min={0.05}
                      max={1}
                      step={0.01}
                      value={brushStrength}
                      onChange={event => setBrushStrength(parseFloat(event.target.value))}
                    />
                  </div>

                  {decayEnabled && <div className="sketch-slider-control" style={decaySliderStyle} {...sliderGuards}>
                    <div className="sketch-slider-control__meta">
                      <span className="sketch-slider-control__name">decay</span>
                      <span className="sketch-slider-control__value">{decayDescriptor}</span>
                    </div>
                    <input
                      type="range"
                      className="sketch-brush-slider sketch-slider-control__input"
                      aria-label="Decay speed"
                      min={0}
                      max={1}
                      step={0.01}
                      value={decayAmount}
                      onChange={event => setDecayAmount(parseFloat(event.target.value))}
                    />
                  </div>}
                </div>
              </>
            )}
          </>
        )}
      </div>}
      {interactionMode === 'explore' && !uiHidden && (
        <UsePrompt onUse={() => { input.useAtRef.current = performance.now() }} />
      )}
      {whistleNote > 0 && (
        <svg key={whistleNote} className="sketch-whistle-note" aria-hidden="true" viewBox="0 0 64 40" fill="none"
          stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M5 29q9-9 18 0t18 0M30 17q8-8 16 0t14-2M12 13q5-5 10 0"/>
        </svg>
      )}
    </div>
    {interactionMode === 'ridge' && (
      <Ridgeline initial={ridge} hidden={uiHidden} paused={interactionBlocked || leaving}
        onCommit={notes => {
          setRidge(notes)
          if (!notes) {
            focus.current = null
            if (perchIndex === EXPLORE_PERCHES.length) {
              Object.assign(exploreStateRef.current, createExploreState())
              exploreSnapRef.current++
              setPerchIndex(0)
            }
          }
        }}
        onWalk={campus ? undefined : notes => {
          const x = summitX(notes)
          focus.current = new THREE.Vector3(x, summitY(Math.max(...notes)), RIDGE_Z)
          visit(EXPLORE_PERCHES.length, x)
        }} />
    )}
    </>
  )
}
