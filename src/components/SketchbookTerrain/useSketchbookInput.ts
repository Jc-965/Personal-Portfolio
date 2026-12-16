import { useCallback, useEffect, useRef, type PointerEvent as ReactPointerEvent, type RefObject } from 'react'
import type * as THREE from 'three'
import { useGyroscope } from '../../context/GyroscopeContext'
import { clamp } from './terrainField.ts'
import {
  EXPLORE_LOOK_SENSITIVITY,
  SURVEY_DRAG_PITCH_SENSITIVITY,
  SURVEY_DRAG_YAW_SENSITIVITY,
  DEFAULT_SURVEY_ZOOM,
  clampZoom,
  wheelZoom,
  createExploreState,
  clampExplorePitch,
  clampSurveyPitch,
  type ExploreState,
  type SketchbookInteractionMode,
} from './sketchbookCamera.ts'
import {
  MAX_LOOK_STEP,
  TOUCH_BRUSH_DELAY_MS,
  TOUCH_BRUSH_SLOP,
  TOUCH_EXPLORE_PITCH,
  TOUCH_EXPLORE_YAW,
  TOUCH_SURVEY_PITCH,
  TOUCH_SURVEY_YAW,
  isHeldKey,
  keyBelongsToControl,
  keyName,
} from './controls.ts'
import type { SketchCursorState } from './animals/AnimalInteraction'
import type { BrushModifier } from './Terrain'

/** Pointer position across the canvas wrapper, 0 to 1 from the top left. `active` is false while it is unused. */
export interface PointerState {
  x: number
  y: number
  active: boolean
  pendingStamp: boolean
}

/** What the keyboard can ask the scene to do. The hook reads them through a ref, so they may change every render. */
export interface SketchbookCommands {
  toggleMode: () => void
  /** Selects a brush by its position in the brush row, counted from 0. */
  pickBrush: (index: number) => void
  /** Grows the brush by this many steps. A negative number shrinks it. */
  resizeBrush: (steps: number) => void
  undo: () => void
  redo: () => void
  whistle: () => void
  /** Called when Shift or Alt starts or stops changing the brush. */
  onBrushModifierChange: (modifier: BrushModifier | null) => void
}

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
  /** True while a dialog covers the scene. All listeners are removed. */
  interactionBlocked: boolean
  commands: SketchbookCommands
  onExplorePointerLockChange: (locked: boolean) => void
  onCursorChange: (state: SketchCursorState) => void
}

/**
 * Turns keyboard, mouse, wheel, touch, and device tilt into the mutable state that the frame loop reads. Nothing
 * here renders. Handlers write to refs, so zooming does not re-render the canvas or reconfigure the scene.
 *
 * In sculpt mode the primary button paints and every other drag turns the survey camera: the right or middle
 * button, or the primary button while Space is held. In explore a drag turns the walker, with a locked pointer on
 * desktop. Shift and Alt change the brush for as long as they are held.
 */
export function useSketchbookInput({
  containerRef,
  carriedRef,
  interactionMode,
  sculptEnabled,
  interactionBlocked,
  commands,
  onExplorePointerLockChange,
  onCursorChange,
}: SketchbookInputOptions) {
  const pointerRef = useRef<PointerState>({ x: 0.5, y: 0.5, active: false, pendingStamp: false })
  const gyroRef = useRef({ x: 0, y: 0 })
  const keysRef = useRef(new Set<string>())
  const surveyOrbitRef = useRef({ yaw: 0, pitch: 0 })
  const exploreStateRef = useRef<ExploreState>(createExploreState())
  const animalGesture = useRef(false)
  const brushActiveRef = useRef(false)
  const brushModifierRef = useRef<BrushModifier | null>(null)
  /** When the jump key or button was last pressed, from performance.now(). Zero once the walker has used it. */
  const jumpRef = useRef(0)
  const cameraDragRef = useRef({ active: false, pointerId: -1, lastX: 0, lastY: 0 })
  const touchStateRef = useRef({
    startX: 0,
    startY: 0,
    startLookX: 0,
    startLookY: 0,
    distance: 0,
    centreX: 0,
    centreY: 0,
    pinching: false,
  })
  const sliderDragging = useRef(false)
  const zoomRef = useRef(DEFAULT_SURVEY_ZOOM)
  const commandsRef = useRef(commands)
  const gyro = useGyroscope()

  useEffect(() => {
    commandsRef.current = commands
  })

  /** Ends any brush stroke or camera drag in progress. */
  const releasePointer = useCallback(() => {
    pointerRef.current.pendingStamp = false
    brushActiveRef.current = false
    cameraDragRef.current.active = false
    pointerRef.current.active = false
  }, [])

  // Shift smooths and Alt swaps raise with dig, in sculpt mode only. Key and pointer events both report the
  // modifiers, so a key that was pressed or released while the window was in the background is still noticed.
  const syncBrushModifier = useCallback((shift: boolean, alt: boolean) => {
    const next: BrushModifier | null = interactionMode !== 'sculpt' ? null : shift ? 'smooth' : alt ? 'invert' : null
    if (brushModifierRef.current === next) return
    brushModifierRef.current = next
    commandsRef.current.onBrushModifierChange(next)
  }, [interactionMode])

  useEffect(() => {
    syncBrushModifier(false, false)
  }, [interactionBlocked, syncBrushModifier])

  useEffect(() => {
    if (interactionMode === 'explore' || document.pointerLockElement !== containerRef.current) return
    document.exitPointerLock()
  }, [containerRef, interactionMode])

  useEffect(() => {
    if (!interactionBlocked) return
    releasePointer()
    keysRef.current.clear()
    jumpRef.current = 0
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
    if (!sculptEnabled || interactionMode === 'ridge') {
      brushActiveRef.current = false
      pointerRef.current.active = false
      onCursorChange('default')
    }
  }, [interactionMode, onCursorChange, onExplorePointerLockChange, releasePointer, sculptEnabled])

  // The lock can end while a dialog is open, so this listener stays attached when the others are removed.
  useEffect(() => {
    const onPointerLockChange = () => {
      cameraDragRef.current.active = false
      onExplorePointerLockChange(document.pointerLockElement === containerRef.current)
    }
    document.addEventListener('pointerlockchange', onPointerLockChange)
    return () => document.removeEventListener('pointerlockchange', onPointerLockChange)
  }, [containerRef, onExplorePointerLockChange])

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
      const name = keyName(event)
      if (keyBelongsToControl(event, name)) return

      // Undo and redo. They use the letter printed on the key, which is where the layout puts Z.
      if (event.metaKey || event.ctrlKey) {
        const letter = (event.key ?? '').toLowerCase()
        const redo = letter === 'z' ? event.shiftKey : letter === 'y' && event.ctrlKey && !event.metaKey
        if (interactionMode === 'sculpt' && !event.altKey && (letter === 'z' || redo)) {
          event.preventDefault()
          if (redo) commandsRef.current.redo()
          else commandsRef.current.undo()
        }
        return
      }

      if (name === 'shift' || name === 'alt') {
        syncBrushModifier(event.shiftKey, event.altKey)
        // A lone Alt would otherwise move focus to the browser menu on Windows and Linux.
        if (name === 'alt' && interactionMode === 'sculpt') event.preventDefault()
      }
      // Alt with another key is a browser or system shortcut.
      if (event.altKey) return

      if (name === 'm') {
        event.preventDefault()
        if (!event.repeat) commandsRef.current.toggleMode()
        return
      }
      if (interactionMode === 'ridge') return

      if (interactionMode === 'sculpt') {
        if (name.length === 1 && name >= '1' && name <= '5') {
          event.preventDefault()
          if (!event.repeat) commandsRef.current.pickBrush(Number(name) - 1)
          return
        }
        if (name === '[' || name === ']') {
          event.preventDefault()
          commandsRef.current.resizeBrush(name === ']' ? 1 : -1)
          return
        }
      } else {
        // The walker stays on the ground, so the camera height keys do nothing here.
        if (name === 'r' || name === 'c') return
        if (name === 'f') {
          event.preventDefault()
          if (!event.repeat) commandsRef.current.whistle()
          return
        }
        if (name === 'space' && !event.repeat) jumpRef.current = performance.now()
      }

      if (isHeldKey(name)) {
        event.preventDefault()
        pressedKeys.add(name)
      }
    }

    const onKeyUp = (event: KeyboardEvent) => {
      const name = keyName(event)
      if (name === 'shift' || name === 'alt') syncBrushModifier(event.shiftKey, event.altKey)
      // macOS sends no keyup for a key that is released while Command is held, so that key would stay down.
      if (name === 'meta') pressedKeys.clear()
      pressedKeys.delete(name)
    }

    const stopMoving = () => {
      pressedKeys.clear()
      syncBrushModifier(false, false)
    }
    window.addEventListener('blur', stopMoving)
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)

    return () => {
      window.removeEventListener('blur', stopMoving)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      pressedKeys.clear()
    }
  }, [interactionBlocked, interactionMode, syncBrushModifier])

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
  const onSliderPointerDown = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    event.stopPropagation()
    sliderDragging.current = true
    pointerRef.current.active = false
  }, [])

  const onSliderPointerEnd = useCallback(() => {
    sliderDragging.current = false
  }, [])

  // Mouse and pen movement: turn the camera during a drag or a pointer lock, otherwise aim the brush.
  useEffect(() => {
    const element = containerRef.current
    if (!element || interactionBlocked) return undefined

    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return
      if (sliderDragging.current) return
      if (isSketchUiTarget(event.target)) {
        pointerRef.current.active = false
        brushActiveRef.current = false
        return
      }
      syncBrushModifier(event.shiftKey, event.altKey)

      const exploring = interactionMode === 'explore'
      const drag = cameraDragRef.current
      const locked = exploring && document.pointerLockElement === element
      if (locked || drag.active) {
        const dx = clamp(locked ? event.movementX : event.clientX - drag.lastX, -MAX_LOOK_STEP, MAX_LOOK_STEP)
        const dy = clamp(locked ? event.movementY : event.clientY - drag.lastY, -MAX_LOOK_STEP, MAX_LOOK_STEP)
        drag.lastX = event.clientX
        drag.lastY = event.clientY
        if (exploring) {
          const state = exploreStateRef.current
          state.yaw += dx * EXPLORE_LOOK_SENSITIVITY
          state.pitch = clampExplorePitch(state.pitch - dy * EXPLORE_LOOK_SENSITIVITY * .92)
        } else {
          const orbit = surveyOrbitRef.current
          orbit.yaw += dx * SURVEY_DRAG_YAW_SENSITIVITY
          orbit.pitch = clampSurveyPitch(orbit.pitch - dy * SURVEY_DRAG_PITCH_SENSITIVITY)
        }
        pointerRef.current.active = false
        return
      }

      // The brush ring follows the pointer only while there is a brush to aim.
      if (interactionMode === 'sculpt' && sculptEnabled) updatePointerFromClient(event.clientX, event.clientY)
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
  }, [carriedRef, containerRef, interactionBlocked, interactionMode, onCursorChange, sculptEnabled, syncBrushModifier, updatePointerFromClient])

  // Mouse and pen buttons, and the pointer lock.
  useEffect(() => {
    const element = containerRef.current
    if (!element || interactionBlocked) return undefined

    const onPointerDown = (event: PointerEvent) => {
      if (!event.isPrimary || isSketchUiTarget(event.target)) return
      if (event.pointerType === 'touch') {
        // The touch handlers run the gesture. They only need to know whether the press landed on an animal.
        animalGesture.current = event.defaultPrevented
        return
      }
      if (event.button > 2) return
      syncBrushModifier(event.shiftKey, event.altKey)

      // Control with a click is the secondary click on macOS.
      const primary = event.button === 0 && !event.ctrlKey
      // The animal handler runs first and cancels a press that picks an animal up or sets it down.
      animalGesture.current = primary && event.defaultPrevented
      if (animalGesture.current) return

      const paints = primary && interactionMode === 'sculpt' && sculptEnabled && !keysRef.current.has('space')
      if (paints) {
        element.setPointerCapture(event.pointerId)
        pointerRef.current.pendingStamp = true
        brushActiveRef.current = true
        updatePointerFromClient(event.clientX, event.clientY)
        return
      }

      // Every other press turns the camera, unless the pointer is already locked.
      if (document.pointerLockElement === element) return
      cameraDragRef.current.active = true
      cameraDragRef.current.pointerId = event.pointerId
      cameraDragRef.current.lastX = event.clientX
      cameraDragRef.current.lastY = event.clientY
      element.setPointerCapture(event.pointerId)
      pointerRef.current.active = false

      // In explore the primary button also asks for a pointer lock. The capture comes first because an element
      // cannot capture a pointer while a lock is pending, and it keeps the drag working when the lock is declined.
      if (interactionMode === 'explore' && primary) {
        element.requestPointerLock?.()?.catch(() => onExplorePointerLockChange(false))
      }
    }

    // The middle button would otherwise start the browser's autoscroll.
    const onMouseDown = (event: MouseEvent) => {
      if (event.button === 1 && !isSketchUiTarget(event.target)) event.preventDefault()
    }

    const finishPointerGesture = (event: PointerEvent) => {
      if (event.type === 'pointercancel') pointerRef.current.pendingStamp = false
      if (cameraDragRef.current.active && cameraDragRef.current.pointerId === event.pointerId) {
        cameraDragRef.current.active = false
        if (element.hasPointerCapture(event.pointerId)) {
          element.releasePointerCapture(event.pointerId)
        }
      }
      brushActiveRef.current = false
    }

    window.addEventListener('blur', releasePointer)
    element.addEventListener('lostpointercapture', finishPointerGesture)
    element.addEventListener('pointerdown', onPointerDown)
    element.addEventListener('mousedown', onMouseDown)
    element.addEventListener('pointerup', finishPointerGesture)
    element.addEventListener('pointercancel', finishPointerGesture)

    return () => {
      window.removeEventListener('blur', releasePointer)
      element.removeEventListener('lostpointercapture', finishPointerGesture)
      element.removeEventListener('pointerdown', onPointerDown)
      element.removeEventListener('mousedown', onMouseDown)
      element.removeEventListener('pointerup', finishPointerGesture)
      element.removeEventListener('pointercancel', finishPointerGesture)
    }
  }, [containerRef, interactionBlocked, interactionMode, onExplorePointerLockChange, releasePointer, sculptEnabled, syncBrushModifier, updatePointerFromClient])

  useEffect(() => {
    const element = containerRef.current
    if (!element || interactionBlocked) return undefined

    // Safari uses gesture events for a trackpad pinch. Chrome and Firefox
    // encode the same gesture as a wheel event with ctrlKey.
    let lastScale = 0
    const onWheel = (event: WheelEvent) => {
      if (isSketchUiTarget(event.target)) return
      // Cancel the event in every mode, so a pinch over the scene never zooms the page itself.
      event.preventDefault()
      if (interactionMode !== 'sculpt' || lastScale || !event.deltaY) return
      zoomRef.current = wheelZoom(zoomRef.current, event.deltaY, event.deltaMode, event.ctrlKey)
    }
    const onGesture = (event: Event) => {
      if (isSketchUiTarget(event.target)) return
      event.preventDefault()
      if (interactionMode !== 'sculpt') return
      const scale = (event as Event & { scale: number }).scale
      if (event.type === 'gesturechange' && lastScale && !touchStateRef.current.pinching && scale > 0) {
        zoomRef.current = clampZoom(zoomRef.current * scale / lastScale)
      }
      lastScale = event.type === 'gestureend' ? 0 : scale
    }

    const gestures = ['gesturestart', 'gesturechange', 'gestureend']
    element.addEventListener('wheel', onWheel, { passive: false })
    for (const type of gestures) element.addEventListener(type, onGesture, { passive: false })
    return () => {
      element.removeEventListener('wheel', onWheel)
      for (const type of gestures) element.removeEventListener(type, onGesture)
    }
  }, [containerRef, interactionBlocked, interactionMode])

  // Touch: one finger looks around, or paints and carries while sculpting. Two fingers zoom the survey camera
  // with their spread and turn it with their midpoint.
  useEffect(() => {
    if (interactionBlocked) return undefined

    const element = containerRef.current
    if (!element) return undefined

    const touchPaints = () => (interactionMode === 'sculpt' && sculptEnabled) || Boolean(carriedRef.current)

    // A second finger usually lands a few frames after the first. The brush therefore waits a moment before it
    // starts, so the beginning of a two-finger gesture does not leave a dab.
    let brushTimer = 0
    const cancelBrush = () => {
      window.clearTimeout(brushTimer)
      brushTimer = 0
    }
    /** Stamps once, and keeps painting when `hold` is true. */
    const startBrush = (hold: boolean) => {
      cancelBrush()
      pointerRef.current.pendingStamp = true
      brushActiveRef.current = hold
    }

    const beginSingleTouch = (touch: Touch) => {
      touchStateRef.current.startX = touch.clientX
      touchStateRef.current.startY = touch.clientY
      touchStateRef.current.startLookX = interactionMode === 'explore'
        ? exploreStateRef.current.yaw
        : surveyOrbitRef.current.yaw
      touchStateRef.current.startLookY = interactionMode === 'explore'
        ? exploreStateRef.current.pitch
        : surveyOrbitRef.current.pitch

      cancelBrush()
      brushActiveRef.current = false
      if (touchPaints()) {
        updatePointerFromClient(touch.clientX, touch.clientY)
        if (!animalGesture.current) brushTimer = window.setTimeout(() => startBrush(true), TOUCH_BRUSH_DELAY_MS)
      } else {
        pointerRef.current.active = false
      }
    }

    const beginPinch = (touches: TouchList) => {
      touchStateRef.current.distance = getTouchDistance(touches)
      touchStateRef.current.centreX = (touches[0].clientX + touches[1].clientX) / 2
      touchStateRef.current.centreY = (touches[0].clientY + touches[1].clientY) / 2
      touchStateRef.current.pinching = true
      cancelBrush()
      pointerRef.current.pendingStamp = false
      brushActiveRef.current = false
      pointerRef.current.active = false
    }

    const onTouchStart = (event: TouchEvent) => {
      if (isSketchUiTarget(event.target)) return
      event.preventDefault()

      if (event.targetTouches.length >= 2) {
        beginPinch(event.targetTouches)
        return
      }

      const touch = event.targetTouches[0]
      if (!touch) return
      touchStateRef.current.pinching = false
      beginSingleTouch(touch)
    }

    const onTouchMove = (event: TouchEvent) => {
      if (isSketchUiTarget(event.target)) return

      if (event.targetTouches.length >= 2) {
        if (interactionMode !== 'sculpt') return

        event.preventDefault()
        brushActiveRef.current = false
        const touches = event.targetTouches
        const state = touchStateRef.current
        const distance = getTouchDistance(touches)
        if (state.distance > 0 && distance > 0) zoomRef.current = clampZoom(zoomRef.current * distance / state.distance)
        state.distance = distance

        // The midpoint turns the camera at the same rate as a one-finger look.
        const centreX = (touches[0].clientX + touches[1].clientX) / 2
        const centreY = (touches[0].clientY + touches[1].clientY) / 2
        const orbit = surveyOrbitRef.current
        orbit.yaw += (centreX - state.centreX) / element.clientWidth * TOUCH_SURVEY_YAW
        orbit.pitch = clampSurveyPitch(orbit.pitch - (centreY - state.centreY) / element.clientHeight * TOUCH_SURVEY_PITCH)
        state.centreX = centreX
        state.centreY = centreY
        pointerRef.current.active = false
        return
      }

      const touch = event.targetTouches[0]
      if (!touch) return

      event.preventDefault()
      if (touchStateRef.current.pinching) return
      if (touchPaints()) {
        updatePointerFromClient(touch.clientX, touch.clientY)
        if (brushTimer) {
          // A finger that is already moving is drawing, so the stroke starts without the rest of the wait.
          const travelled = Math.hypot(touch.clientX - touchStateRef.current.startX, touch.clientY - touchStateRef.current.startY)
          if (travelled > TOUCH_BRUSH_SLOP) startBrush(true)
        } else {
          brushActiveRef.current = !animalGesture.current
        }
        return
      }

      // The look angles are absolute from where the drag began, in radians per screen width or height.
      brushActiveRef.current = false
      const dx = (touch.clientX - touchStateRef.current.startX) / element.clientWidth
      const dy = (touch.clientY - touchStateRef.current.startY) / element.clientHeight
      if (interactionMode === 'explore') {
        exploreStateRef.current.yaw = touchStateRef.current.startLookX + dx * TOUCH_EXPLORE_YAW
        exploreStateRef.current.pitch = clampExplorePitch(touchStateRef.current.startLookY - dy * TOUCH_EXPLORE_PITCH)
      } else {
        surveyOrbitRef.current.yaw = touchStateRef.current.startLookX + dx * TOUCH_SURVEY_YAW
        surveyOrbitRef.current.pitch = clampSurveyPitch(touchStateRef.current.startLookY - dy * TOUCH_SURVEY_PITCH)
      }
      pointerRef.current.active = false
    }

    const onTouchEnd = (event: TouchEvent) => {
      if (event.type === 'touchcancel') {
        cancelBrush()
        pointerRef.current.pendingStamp = false
      }
      if (isSketchUiTarget(event.target)) return
      if (event.targetTouches.length >= 2) {
        beginPinch(event.targetTouches)
        return
      }

      // Lifting one finger after a pinch must not stamp a new hill.
      if (event.targetTouches.length === 1) {
        if (!touchStateRef.current.pinching) beginSingleTouch(event.targetTouches[0])
        return
      }

      touchStateRef.current.pinching = false
      touchStateRef.current.distance = 0
      // A tap that ends before the wait is over still leaves one dab.
      if (brushTimer) startBrush(false)
      else brushActiveRef.current = false
      pointerRef.current.active = false
      if (!carriedRef.current) onCursorChange('default')
    }

    element.addEventListener('touchstart', onTouchStart, { passive: false })
    element.addEventListener('touchmove', onTouchMove, { passive: false })
    element.addEventListener('touchend', onTouchEnd)
    element.addEventListener('touchcancel', onTouchEnd)

    return () => {
      cancelBrush()
      element.removeEventListener('touchstart', onTouchStart)
      element.removeEventListener('touchmove', onTouchMove)
      element.removeEventListener('touchend', onTouchEnd)
      element.removeEventListener('touchcancel', onTouchEnd)
    }
  }, [carriedRef, containerRef, interactionBlocked, interactionMode, onCursorChange, sculptEnabled, updatePointerFromClient])

  return {
    zoomRef,
    pointerRef,
    gyroRef,
    keysRef,
    surveyOrbitRef,
    exploreStateRef,
    brushActiveRef,
    brushModifierRef,
    jumpRef,
    releasePointer,
    onSliderPointerDown,
    onSliderPointerEnd,
  }
}
