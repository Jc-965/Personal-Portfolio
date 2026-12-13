import { useRef, useEffect, useState, useCallback, useImperativeHandle, type CSSProperties, type Dispatch, type Ref, type SetStateAction } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import Terrain from './Terrain'
import TerrainPopulation from './TerrainPopulation'
import SkyDome from './SkyDome'
import SketchPostProcessing from './SketchPostProcessing'
import CameraController from './CameraController'
import AnimalInteraction, { type AnimalInteractionKind, type SketchCursorState } from './animals/AnimalInteraction'
import { getTerrainHeight } from './terrainField.ts'
import useIsPhone from '../../hooks/useIsPhone'
import useTouchDevice from '../../hooks/useTouchDevice'
import { useTerrainDeformation, DEFAULT_DECAY_AMOUNT } from './useTerrainDeformation'
import { BRUSH_MODES, type BrushMode } from './terrainDeformation.ts'
import { useSketchbookInput } from './useSketchbookInput'
import {
  DEFAULT_SURVEY_ZOOM,
  DEFAULT_VIEW_INDEX,
  EXPLORE_MARGIN,
  RECOMMENDED_CAPTURE_VIEW,
  SURVEY_VIEWS,
  clampTerrainBounds,
  type CameraOverride,
  type SketchbookInteractionMode,
} from './sketchbookCamera.ts'
import {
  DEFAULT_PERCH_INDEX,
  RESOLVED_EXPLORE_PERCHES,
  collectSceneSubjects,
  getRecommendedCaptureView,
} from './scenicViews.ts'

// The stylesheet hides the native cursor over the canvas with an !important rule. Explore mode shows it while
// the pointer is not locked, and only an inline !important declaration overrides that rule.
function CursorEnforcer({ cursor }: { cursor: string }) {
  const { gl } = useThree()

  useFrame(() => {
    const canvas = gl.domElement
    if (canvas.style.cursor !== cursor) {
      canvas.style.setProperty('cursor', cursor, 'important')
    }
  })

  return null
}

function SceneCleanup() {
  const { gl, scene } = useThree()

  useEffect(() => {
    return () => {
      scene.traverse((obj: THREE.Object3D) => {
        if ((obj as THREE.Mesh).isMesh || (obj as THREE.InstancedMesh).isInstancedMesh) {
          const mesh = obj as THREE.Mesh
          mesh.geometry?.dispose()
          const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
          for (const material of materials) {
            if (!material) continue
            for (const value of Object.values(material as unknown as Record<string, unknown>)) {
              if (value instanceof THREE.Texture) value.dispose()
            }
            ;(material as THREE.Material).dispose()
          }
        }
      })
      gl.renderLists.dispose()
      gl.dispose()
    }
  }, [gl, scene])

  return null
}

export interface SketchbookCanvasCaptureSet {
  current: string
  recommended: string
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
  ref: Ref<SketchbookCanvasHandle>
  interactionMode: SketchbookInteractionMode
  onInteractionModeChange: Dispatch<SetStateAction<SketchbookInteractionMode>>
  sculptEnabled: boolean
  onSculptEnabledChange: Dispatch<SetStateAction<boolean>>
  explorePointerLocked: boolean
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

const captureCanvasDataUrl = (renderer: THREE.WebGLRenderer) => renderer.domElement.toDataURL('image/png')

// Labels for the sculpt panel's brush button and its two sliders.
const BRUSH_LABELS: Record<BrushMode, string> = {
  raise: 'raise',
  lower: 'dig',
  flatten: 'flatten',
  smooth: 'smooth',
  noise: 'roughen',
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
  ref,
  interactionMode,
  onInteractionModeChange,
  sculptEnabled,
  onSculptEnabledChange,
  explorePointerLocked,
  onExplorePointerLockChange,
  onCursorChange,
  onInteraction,
  uiHidden,
  interactionBlocked,
}: SketchbookCanvasProps) {
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null)
  const cameraRef = useRef<THREE.Camera | null>(null)
  const cameraOverrideRef = useRef<CameraOverride | null>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const animalsRef = useRef<THREE.Group | null>(null)
  const terrainRef = useRef<THREE.Mesh | null>(null)
  const carriedRef = useRef<THREE.Mesh | null>(null)
  const isPhone = useIsPhone()
  const isTouchDevice = useTouchDevice()
  const isMobile = isPhone || isTouchDevice
  const [viewIndex, setViewIndex] = useState(DEFAULT_VIEW_INDEX)
  const [perchIndex, setPerchIndex] = useState(DEFAULT_PERCH_INDEX)
  const [zoom, setZoom] = useState(DEFAULT_SURVEY_ZOOM)
  const [brushMode, setBrushMode] = useState<BrushMode>('raise')
  const [brushStrength, setBrushStrength] = useState(0.2)
  const [decayEnabled, setDecayEnabled] = useState(true)
  const [decayAmount, setDecayAmount] = useState(DEFAULT_DECAY_AMOUNT * 0.7)
  const deformation = useTerrainDeformation({ decayEnabled, decayAmount })

  const toggleMode = useCallback(() => {
    onInteractionModeChange(mode => (mode === 'explore' ? 'sculpt' : 'explore'))
  }, [onInteractionModeChange])

  const input = useSketchbookInput({
    containerRef,
    carriedRef,
    interactionMode,
    sculptEnabled,
    isMobile,
    interactionBlocked,
    zoom,
    setZoom,
    onToggleMode: toggleMode,
    onExplorePointerLockChange,
    onCursorChange,
  })
  const { surveyOrbitRef, releasePointer, onSliderPointerDown, onSliderPointerEnd } = input

  const sampleTerrainHeight = useCallback((x: number, z: number) => {
    const sampleX = clampTerrainBounds(x, EXPLORE_MARGIN)
    const sampleZ = clampTerrainBounds(z, EXPLORE_MARGIN)
    return getTerrainHeight(sampleX, sampleZ) + deformation.getDeformOffset(sampleX, sampleZ)
  }, [deformation])

  const cycleView = useCallback(() => {
    surveyOrbitRef.current.yaw = 0
    surveyOrbitRef.current.pitch = 0
    setViewIndex(index => (index + 1) % SURVEY_VIEWS.length)
  }, [surveyOrbitRef])
  const cyclePerch = useCallback(() => {
    setPerchIndex(index => (index + 1) % RESOLVED_EXPLORE_PERCHES.length)
    onInteractionModeChange('explore')
  }, [onInteractionModeChange])
  const cycleBrush = useCallback(() => {
    setBrushMode(mode => {
      const index = BRUSH_MODES.indexOf(mode)
      return BRUSH_MODES[(index + 1) % BRUSH_MODES.length]
    })
  }, [])
  // Pointer lock must be requested from the click itself. Browsers refuse it outside a user gesture.
  const activateExploreMode = useCallback(() => {
    if (!isMobile) {
      containerRef.current?.requestPointerLock?.()
    }
    onInteractionModeChange('explore')
  }, [isMobile, onInteractionModeChange])

  const activateSculptMode = useCallback(() => {
    releasePointer()
    onInteractionModeChange('sculpt')
    if (document.pointerLockElement === containerRef.current) {
      document.exitPointerLock()
    }
  }, [onInteractionModeChange, releasePointer])

  // Photos are read straight from the canvas, which is why the renderer keeps its drawing buffer. The waits
  // let the frame loop draw the view that is about to be read.
  useImperativeHandle(ref, () => ({
    capturePhotos: async (options) => {
      const renderer = rendererRef.current
      const camera = cameraRef.current
      if (!renderer) throw new Error('Sketch renderer is not ready')

      await waitForAnimationFrames(2)
      const current = captureCanvasDataUrl(renderer)
      options?.onCurrentCaptured?.(current)
      await waitForAnimationFrames(2)

      let recommended = current
      try {
        const recommendedView = camera
          ? getRecommendedCaptureView(camera, collectSceneSubjects(animalsRef.current), sampleTerrainHeight)
          : {
            position: new THREE.Vector3(...RECOMMENDED_CAPTURE_VIEW.pos),
            lookAt: new THREE.Vector3(...RECOMMENDED_CAPTURE_VIEW.look),
          }

        cameraOverrideRef.current = recommendedView
        await waitForAnimationFrames(3)
        recommended = captureCanvasDataUrl(renderer)
      } finally {
        cameraOverrideRef.current = null
        await waitForAnimationFrames(2)
      }

      return { current, recommended }
    },
  }), [sampleTerrainHeight])

  const viewName = SURVEY_VIEWS[viewIndex % SURVEY_VIEWS.length].name
  const perch = RESOLVED_EXPLORE_PERCHES[perchIndex % RESOLVED_EXPLORE_PERCHES.length]
  const brushDescriptor = describeBrushStrength(brushStrength)
  const decayDescriptor = decayEnabled ? describeDecayAmount(decayAmount) : 'paused'
  const brushSliderStyle = { '--sketch-slider-fill': `${brushStrength * 100}%` } as CSSProperties
  const decaySliderStyle = { '--sketch-slider-fill': `${decayAmount * 100}%` } as CSSProperties
  const canvasCursor = interactionMode === 'explore' && !explorePointerLocked ? 'default' : 'none'

  return (
    <div ref={containerRef} className={`sketchbook-canvas-wrapper sketchbook-canvas-wrapper--${interactionMode}`}>
      <Canvas
        dpr={[1, Math.min(window.devicePixelRatio, 1.1)]}
        gl={{ antialias: false, powerPreference: 'high-performance', alpha: false, preserveDrawingBuffer: true }}
        camera={{ position: [0, 10, 30], fov: 62, near: 0.1, far: 320 }}
        frameloop="always"
        onCreated={({ gl, camera }) => {
          rendererRef.current = gl
          cameraRef.current = camera
        }}
      >
        <SceneCleanup />
        <CursorEnforcer cursor={canvasCursor} />
        <color attach="background" args={['#bcc8cc']} />
        <ambientLight intensity={0.36} />
        <directionalLight position={[36, 34, 16]} intensity={1.04} color="#ecd9ba" />
        <directionalLight position={[-20, 18, -14]} intensity={0.34} color="#cfdae0" />
        <hemisphereLight args={['#cedadd', '#8a775a', 0.78]} />

        <SkyDome isMobile={isMobile} />

        <CameraController
          gyroRef={input.gyroRef}
          keysRef={input.keysRef}
          surveyOrbitRef={surveyOrbitRef}
          cameraOverrideRef={cameraOverrideRef}
          exploreStateRef={input.exploreStateRef}
          sampleTerrainHeight={sampleTerrainHeight}
          interactionMode={interactionMode}
          isMobile={isMobile}
          viewIndex={viewIndex}
          zoom={zoom}
          perchIndex={perchIndex}
        />
        <Terrain
          pointerRef={input.pointerRef}
          meshRef={terrainRef}
          brushEnabled={interactionMode === 'sculpt' && sculptEnabled}
          brushActiveRef={input.brushActiveRef}
          brushMode={brushMode}
          brushStrength={brushStrength}
          deformation={deformation}
        />
        <TerrainPopulation
          isMobile={isMobile}
          animalsRef={animalsRef}
          carriedRef={carriedRef}
          getDeformOffset={deformation.getDeformOffset}
        />
        <AnimalInteraction
          enabled={interactionMode === 'sculpt' && sculptEnabled}
          animalsRef={animalsRef}
          terrainRef={terrainRef}
          eventTargetRef={containerRef}
          pointerRef={input.pointerRef}
          carriedRef={carriedRef}
          onCursorChange={onCursorChange}
          onInteraction={onInteraction}
        />

        <fogExp2 attach="fog" args={['#c6d1d2', 0.0079]} />
        <SketchPostProcessing />
      </Canvas>

      {!uiHidden && (
        <div className="sketch-mode-switch sketch-mode-switch--floating sketch-ui-surface">
          <button
            className={`sketch-btn sketch-mode-switch__btn ${interactionMode === 'explore' ? 'sketch-btn--active' : ''}`}
            onClick={activateExploreMode}
          >
            explore
          </button>
          <button
            className={`sketch-btn sketch-mode-switch__btn ${interactionMode === 'sculpt' ? 'sketch-btn--active' : ''}`}
            onClick={activateSculptMode}
          >
            sculpt
          </button>
        </div>
      )}

      <div
        className={`sketch-side-panel sketch-side-panel--${interactionMode} sketch-ui-surface ${uiHidden ? 'sketch-side-panel--hidden' : ''}`}
      >
        {interactionMode === 'explore' ? (
          <div className="sketch-side-panel__section sketch-side-panel__section--explore">
            <button
              className="sketch-btn sketch-side-panel__wide-btn sketch-side-panel__wide-btn--explore"
              onClick={cyclePerch}
            >
              perch: {perch.label}
            </button>
          </div>
        ) : (
          <>
            <div className="sketch-side-panel__section sketch-side-panel__section--survey">
              <button
                className="sketch-btn sketch-side-panel__wide-btn sketch-side-panel__wide-btn--survey"
                onClick={cycleView}
              >
                survey: {viewName}
              </button>
            </div>

            <div className="sketch-side-panel__section">
              <button
                className={`sketch-btn sketch-side-panel__wide-btn ${sculptEnabled ? 'sketch-btn--active' : ''}`}
                onClick={() => onSculptEnabledChange(enabled => !enabled)}
              >
                {sculptEnabled ? 'sculpt on' : 'sculpt off'}
              </button>
            </div>

            {sculptEnabled && (
              <>
                <div className="sketch-side-panel__section sketch-side-panel__section--pair">
                  <button
                    className={`sketch-btn sketch-btn--brush-toggle ${decayEnabled ? 'sketch-btn--active' : ''}`}
                    onClick={() => setDecayEnabled(enabled => !enabled)}
                  >
                    {decayEnabled ? 'decay on' : 'decay hold'}
                  </button>

                  <button className="sketch-btn sketch-btn--brush-mode" onClick={cycleBrush}>
                    {BRUSH_LABELS[brushMode]}
                  </button>
                </div>

                <div className="sketch-side-panel__section sketch-side-panel__section--sliders">
                  <div
                    className="sketch-slider-control"
                    style={brushSliderStyle}
                    onPointerDown={onSliderPointerDown}
                    onPointerUp={onSliderPointerEnd}
                    onPointerCancel={onSliderPointerEnd}
                    onLostPointerCapture={onSliderPointerEnd}
                  >
                    <div className="sketch-slider-control__meta">
                      <span className="sketch-slider-control__name">brush</span>
                      <span className="sketch-slider-control__value">{brushDescriptor}</span>
                    </div>
                    <input
                      type="range"
                      className="sketch-brush-slider sketch-slider-control__input"
                      min={0.05}
                      max={1}
                      step={0.01}
                      value={brushStrength}
                      onChange={event => setBrushStrength(parseFloat(event.target.value))}
                    />
                  </div>

                  <div
                    className="sketch-slider-control"
                    style={decaySliderStyle}
                    onPointerDown={onSliderPointerDown}
                    onPointerUp={onSliderPointerEnd}
                    onPointerCancel={onSliderPointerEnd}
                    onLostPointerCapture={onSliderPointerEnd}
                  >
                    <div className="sketch-slider-control__meta">
                      <span className="sketch-slider-control__name">decay</span>
                      <span className="sketch-slider-control__value">{decayDescriptor}</span>
                    </div>
                    <input
                      type="range"
                      className="sketch-brush-slider sketch-slider-control__input"
                      min={0}
                      max={1}
                      step={0.01}
                      value={decayAmount}
                      onChange={event => setDecayAmount(parseFloat(event.target.value))}
                    />
                  </div>
                </div>
              </>
            )}
          </>
        )}
      </div>
    </div>
  )
}
