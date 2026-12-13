import { useCallback, useEffect, useRef, type Dispatch, type PointerEvent as ReactPointerEvent, type RefObject, type SetStateAction } from 'react'
import type * as THREE from 'three'
import { useGyroscope } from '../../context/GyroscopeContext'
import { clamp } from './terrainField.ts'
import {
  EXPLORE_LOOK_SENSITIVITY,
  SURVEY_DRAG_PITCH_SENSITIVITY,
  SURVEY_DRAG_YAW_SENSITIVITY,
  SURVEY_ZOOM_MAX,
  SURVEY_ZOOM_MIN,
  clampExplorePitch,
  clampSurveyPitch,
  type ExploreState,
  type SketchbookInteractionMode,
} from './sketchbookCamera.ts'
import { createExploreState } from './scenicViews.ts'
import type { SketchCursorState } from './animals/AnimalInteraction'

/** Pointer position across the canvas wrapper, 0 to 1 from the top left. `active` is false while it is unused. */
export interface PointerState {
  x: number
  y: number
  active: boolean
}

const MOVEMENT_KEYS = ['w', 'a', 's', 'd', 'q', 'e', 'c', 'r', 'shift', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright']

const isSketchUiTarget = (target: EventTarget | null) => {
  const element = target instanceof Element ? target : null
  return Boolean(element?.closest('.sketch-ui-surface') || element?.closest('.sketch-back-btn'))
}

const getTouchDistance = (touches: TouchList) => {
  if (touches.length < 2) return 0
  const [first, second] = [touches[0], touches[1]]
  return Math.hypot(first.clientX - second.clientX, first.clientY - second.clientY)
}

interface SketchbookInputOptions {
  /** The canvas wrapper. It receives every pointer, wheel, and touch event of the scene. */
  containerRef: RefObject<HTMLDivElement | null>
  /** The animal being carried. A touch drag moves it even when sculpting is off. */
  carriedRef: RefObject<THREE.Mesh | null>
  interactionMode: SketchbookInteractionMode
  sculptEnabled: boolean
  /** Phone or touch device: touch gestures replace the mouse, and pointer lock is not used. */
  isMobile: boolean
  /** True while a dialog covers the scene. All listeners are removed. */
  interactionBlocked: boolean
  zoom: number
  setZoom: Dispatch<SetStateAction<number>>
  onToggleMode: () => void
  onExplorePointerLockChange: (locked: boolean) => void
  onCursorChange: (state: SketchCursorState) => void
}

/**
 * Turns keyboard, mouse, wheel, touch, and device tilt into the mutable state that the frame loop reads. Nothing
 * here renders. Handlers write to refs, and only zoom and pointer lock go through React state.
 *
 * What a drag does depends on the mode. In explore it turns the walker (with a locked pointer on desktop). In
 * sculpt mode it turns the survey camera, or paints with the brush while sculpting is on.
 */
export function useSketchbookInput({
  containerRef,
  carriedRef,
  interactionMode,
  sculptEnabled,
  isMobile,
  interactionBlocked,
  zoom,
  setZoom,
  onToggleMode,
  onExplorePointerLockChange,
  onCursorChange,
}: SketchbookInputOptions) {
  const pointerRef = useRef<PointerState>({ x: 0.5, y: 0.5, active: false })
  const gyroRef = useRef({ x: 0, y: 0 })
  const keysRef = useRef(new Set<string>())
  const surveyOrbitRef = useRef({ yaw: 0, pitch: 0 })
  const exploreStateRef = useRef<ExploreState>(createExploreState())
  const brushActiveRef = useRef(false)
  const cameraDragRef = useRef({ active: false, pointerId: -1, lastX: 0, lastY: 0 })
  const touchStateRef = useRef({
    startX: 0,
    startY: 0,
    startLookX: 0,
    startLookY: 0,
    startZoom: 0,
    startDistance: 0,
  })
  const sliderDragging = useRef(false)
  const zoomRef = useRef(zoom)
  const gyro = useGyroscope()

  /** Ends any brush stroke or camera drag in progress. */
  const releasePointer = useCallback(() => {
    brushActiveRef.current = false
    cameraDragRef.current.active = false
    pointerRef.current.active = false
  }, [])

  useEffect(() => {
    zoomRef.current = zoom
  }, [zoom])

  useEffect(() => {
    if (interactionMode === 'explore' || document.pointerLockElement !== containerRef.current) return
    document.exitPointerLock()
  }, [containerRef, interactionMode])

  useEffect(() => {
    if (!interactionBlocked) return
    releasePointer()
    keysRef.current.clear()
    if (document.pointerLockElement === containerRef.current) {
      document.exitPointerLock()
    }
  }, [containerRef, interactionBlocked, releasePointer])

  useEffect(() => {
    if (interactionMode === 'explore') {
      releasePointer()
      onCursorChange('default')
      return
    }

    onExplorePointerLockChange(false)
    if (!sculptEnabled) {
      brushActiveRef.current = false
      pointerRef.current.active = false
      onCursorChange('default')
    }
  }, [interactionMode, onCursorChange, onExplorePointerLockChange, releasePointer, sculptEnabled])

  useEffect(() => {
    if (!gyro.permitted) return

    return gyro.subscribe((x, y) => {
      gyroRef.current.x = x
      gyroRef.current.y = y
    })
  }, [gyro, gyro.permitted])

  useEffect(() => {
    if (interactionBlocked) return undefined
    const pressedKeys = keysRef.current

    const onKeyDown = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase()

      if (event.metaKey || event.ctrlKey || event.altKey) {
        return
      }

      if (key === 'tab') {
        event.preventDefault()
        onToggleMode()
        return
      }

      if (MOVEMENT_KEYS.includes(key)) {
        event.preventDefault()
        pressedKeys.add(key)
      }
    }

    const onKeyUp = (event: KeyboardEvent) => {
      pressedKeys.delete(event.key.toLowerCase())
    }

    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)

    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      pressedKeys.clear()
    }
  }, [interactionBlocked, onToggleMode])

  const updatePointerFromClient = useCallback((clientX: number, clientY: number) => {
    const element = containerRef.current
    if (!element) return

    const rect = element.getBoundingClientRect()
    pointerRef.current.x = clamp((clientX - rect.left) / rect.width, 0, 1)
    pointerRef.current.y = clamp((clientY - rect.top) / rect.height, 0, 1)
    pointerRef.current.active = true
  }, [containerRef])

  // A native range input does not stop pointer events from reaching the canvas wrapper, so the brush would follow
  // the pointer while a slider is dragged.
  const onSliderPointerDown = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    event.stopPropagation()
    sliderDragging.current = true
    pointerRef.current.active = false
  }, [])

  const onSliderPointerEnd = useCallback(() => {
    sliderDragging.current = false
  }, [])

  // Mouse movement: look in explore, orbit or paint in sculpt mode.
  useEffect(() => {
    const element = containerRef.current
    if (!element || interactionBlocked) return undefined

    const onPointerMove = (event: PointerEvent) => {
      if (isMobile && event.pointerType !== 'mouse') return
      if (sliderDragging.current) return
      if (isSketchUiTarget(event.target)) return

      if (interactionMode === 'explore') {
        if (event.pointerType === 'mouse') {
          const locked = document.pointerLockElement === element
          if (!locked) {
            pointerRef.current.active = false
            return
          }

          const dx = event.movementX
          const dy = event.movementY
          if (dx !== 0 || dy !== 0) {
            exploreStateRef.current.yaw -= dx * EXPLORE_LOOK_SENSITIVITY
            exploreStateRef.current.pitch = clampExplorePitch(
              exploreStateRef.current.pitch - dy * EXPLORE_LOOK_SENSITIVITY * 0.92,
            )
          }
        }
        pointerRef.current.active = false
        return
      }

      if (!sculptEnabled) {
        if (cameraDragRef.current.active && event.pointerType === 'mouse') {
          const dx = event.clientX - cameraDragRef.current.lastX
          const dy = event.clientY - cameraDragRef.current.lastY
          cameraDragRef.current.lastX = event.clientX
          cameraDragRef.current.lastY = event.clientY

          if (dx !== 0 || dy !== 0) {
            surveyOrbitRef.current.yaw -= dx * SURVEY_DRAG_YAW_SENSITIVITY
            surveyOrbitRef.current.pitch = clampSurveyPitch(
              surveyOrbitRef.current.pitch - dy * SURVEY_DRAG_PITCH_SENSITIVITY,
            )
          }
        }
        pointerRef.current.active = false
        return
      }

      updatePointerFromClient(event.clientX, event.clientY)
    }

    const onPointerLeave = () => {
      brushActiveRef.current = false
      // A captured camera drag continues outside the wrapper.
      if (!cameraDragRef.current.active || !element.hasPointerCapture(cameraDragRef.current.pointerId)) {
        cameraDragRef.current.active = false
      }
      pointerRef.current.active = false
      if (!carriedRef.current) onCursorChange('default')
    }

    element.addEventListener('pointermove', onPointerMove)
    element.addEventListener('pointerleave', onPointerLeave)
    return () => {
      element.removeEventListener('pointermove', onPointerMove)
      element.removeEventListener('pointerleave', onPointerLeave)
    }
  }, [carriedRef, containerRef, interactionBlocked, interactionMode, isMobile, onCursorChange, sculptEnabled, updatePointerFromClient])

  // Mouse buttons and pointer lock, desktop only.
  useEffect(() => {
    const element = containerRef.current
    if (!element || isMobile || interactionBlocked) return undefined

    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' || isSketchUiTarget(event.target)) return

      if (interactionMode === 'explore') {
        if (document.pointerLockElement !== element) {
          element.requestPointerLock()
        }
        return
      }

      if (!sculptEnabled) {
        cameraDragRef.current.active = true
        cameraDragRef.current.pointerId = event.pointerId
        cameraDragRef.current.lastX = event.clientX
        cameraDragRef.current.lastY = event.clientY
        element.setPointerCapture(event.pointerId)
        pointerRef.current.active = false
        return
      }

      brushActiveRef.current = true
      updatePointerFromClient(event.clientX, event.clientY)
    }

    const finishPointerGesture = (event: PointerEvent) => {
      if (cameraDragRef.current.active && cameraDragRef.current.pointerId === event.pointerId) {
        cameraDragRef.current.active = false
        if (element.hasPointerCapture(event.pointerId)) {
          element.releasePointerCapture(event.pointerId)
        }
      }
      brushActiveRef.current = false
    }

    const onPointerLockChange = () => {
      onExplorePointerLockChange(document.pointerLockElement === element)
    }

    element.addEventListener('pointerdown', onPointerDown)
    element.addEventListener('pointerup', finishPointerGesture)
    element.addEventListener('pointercancel', finishPointerGesture)
    document.addEventListener('pointerlockchange', onPointerLockChange)

    return () => {
      element.removeEventListener('pointerdown', onPointerDown)
      element.removeEventListener('pointerup', finishPointerGesture)
      element.removeEventListener('pointercancel', finishPointerGesture)
      document.removeEventListener('pointerlockchange', onPointerLockChange)
    }
  }, [containerRef, interactionBlocked, interactionMode, isMobile, onExplorePointerLockChange, sculptEnabled, updatePointerFromClient])

  useEffect(() => {
    const element = containerRef.current
    if (!element || interactionBlocked) return undefined

    const onWheel = (event: WheelEvent) => {
      if (interactionMode !== 'sculpt') return
      event.preventDefault()
      setZoom(value => clamp(value + (event.deltaY < 0 ? 0.045 : -0.045), SURVEY_ZOOM_MIN, SURVEY_ZOOM_MAX))
    }

    element.addEventListener('wheel', onWheel, { passive: false })
    return () => element.removeEventListener('wheel', onWheel)
  }, [containerRef, interactionBlocked, interactionMode, setZoom])

  // Touch: one finger looks around, or paints and carries while sculpting. Two fingers zoom the survey camera.
  useEffect(() => {
    if (!isMobile || interactionBlocked) return undefined

    const element = containerRef.current
    if (!element) return undefined

    const touchPaints = () => (interactionMode === 'sculpt' && sculptEnabled) || Boolean(carriedRef.current)

    const beginSingleTouch = (touch: Touch) => {
      touchStateRef.current.startX = touch.clientX
      touchStateRef.current.startY = touch.clientY
      touchStateRef.current.startLookX = interactionMode === 'explore'
        ? exploreStateRef.current.yaw
        : surveyOrbitRef.current.yaw
      touchStateRef.current.startLookY = interactionMode === 'explore'
        ? exploreStateRef.current.pitch
        : surveyOrbitRef.current.pitch

      if (touchPaints()) {
        brushActiveRef.current = true
        updatePointerFromClient(touch.clientX, touch.clientY)
      } else {
        brushActiveRef.current = false
        pointerRef.current.active = false
      }
    }

    const beginPinch = (touches: TouchList) => {
      touchStateRef.current.startDistance = getTouchDistance(touches)
      touchStateRef.current.startZoom = zoomRef.current
      brushActiveRef.current = false
      pointerRef.current.active = false
    }

    const onTouchStart = (event: TouchEvent) => {
      if (isSketchUiTarget(event.target)) return
      event.preventDefault()

      if (event.touches.length >= 2) {
        beginPinch(event.touches)
        return
      }

      const touch = event.touches[0]
      if (!touch) return
      beginSingleTouch(touch)
    }

    const onTouchMove = (event: TouchEvent) => {
      if (isSketchUiTarget(event.target)) return

      if (event.touches.length >= 2) {
        if (interactionMode !== 'sculpt') return

        event.preventDefault()
        brushActiveRef.current = false
        const distance = getTouchDistance(event.touches)
        if (!touchStateRef.current.startDistance) {
          touchStateRef.current.startDistance = distance
          touchStateRef.current.startZoom = zoomRef.current
        }

        const nextZoom = clamp(
          touchStateRef.current.startZoom + (distance - touchStateRef.current.startDistance) * 0.0035,
          SURVEY_ZOOM_MIN,
          SURVEY_ZOOM_MAX,
        )
        setZoom(nextZoom)
        pointerRef.current.active = false
        return
      }

      const touch = event.touches[0]
      if (!touch) return

      event.preventDefault()
      if (touchPaints()) {
        brushActiveRef.current = true
        updatePointerFromClient(touch.clientX, touch.clientY)
        return
      }

      // The look angles are absolute from where the drag began, in radians per screen width or height.
      brushActiveRef.current = false
      const dx = (touch.clientX - touchStateRef.current.startX) / element.clientWidth
      const dy = (touch.clientY - touchStateRef.current.startY) / element.clientHeight
      if (interactionMode === 'explore') {
        exploreStateRef.current.yaw = touchStateRef.current.startLookX - dx * 4.1
        exploreStateRef.current.pitch = clampExplorePitch(touchStateRef.current.startLookY - dy * 2.9)
      } else {
        surveyOrbitRef.current.yaw = touchStateRef.current.startLookX - dx * 4.4
        surveyOrbitRef.current.pitch = clampSurveyPitch(touchStateRef.current.startLookY - dy * 2.8)
      }
      pointerRef.current.active = false
    }

    const onTouchEnd = (event: TouchEvent) => {
      if (event.touches.length >= 2) {
        beginPinch(event.touches)
        return
      }

      // One finger is left after a pinch. It starts a new single-finger gesture from where it is.
      if (event.touches.length === 1) {
        beginSingleTouch(event.touches[0])
        return
      }

      touchStateRef.current.startDistance = 0
      brushActiveRef.current = false
      pointerRef.current.active = false
      if (!carriedRef.current) onCursorChange('default')
    }

    element.addEventListener('touchstart', onTouchStart, { passive: false })
    element.addEventListener('touchmove', onTouchMove, { passive: false })
    element.addEventListener('touchend', onTouchEnd)
    element.addEventListener('touchcancel', onTouchEnd)

    return () => {
      element.removeEventListener('touchstart', onTouchStart)
      element.removeEventListener('touchmove', onTouchMove)
      element.removeEventListener('touchend', onTouchEnd)
      element.removeEventListener('touchcancel', onTouchEnd)
    }
  }, [carriedRef, containerRef, interactionBlocked, interactionMode, isMobile, onCursorChange, sculptEnabled, setZoom, updatePointerFromClient])

  return {
    pointerRef,
    gyroRef,
    keysRef,
    surveyOrbitRef,
    exploreStateRef,
    brushActiveRef,
    releasePointer,
    onSliderPointerDown,
    onSliderPointerEnd,
  }
}
