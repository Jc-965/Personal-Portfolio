import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import type { PositionPatch } from './positionSync'
import { findStarAt, getRenderPosition, pushEffect, type SkyScene } from './skyScene'
import { clamp01, getMotionKey, type Star } from './star'
import type { StarStore } from './starStore'

// A press picks the star up only within this distance of it. Touch gets a
// wider target.
const GRAB_RADIUS_MOUSE_PX = 24
const GRAB_RADIUS_TOUCH_PX = 36
// Two taps within this time and distance send the star gliding to that point.
const DOUBLE_TAP_WINDOW_MS = 350
const DOUBLE_TAP_RADIUS_PX = 40
// How long the tooltip stays after the pointer leaves the canvas.
const TOOLTIP_HIDE_DELAY_MS = 600

interface SkyInputOptions {
  canvasRef: RefObject<HTMLCanvasElement | null>
  storeRef: RefObject<StarStore>
  sceneRef: RefObject<SkyScene>
  requestDraw: () => void
  /** Show the tooltip for a star, or hide it for null. */
  syncTooltip: (star: Star | null) => void
  /** Stop the entrance flight or glide when the visitor takes direct control of the star. */
  cancelVisitStarAnimations: () => void
  /** Move the visitor's star at once and queue the position for the server. */
  moveVisitStar: (point: PositionPatch) => void
  /** Send the waiting position without waiting out the sync interval. */
  flushPosition: () => void
}

/**
 * Pointer, keyboard, and hover input on the sky canvas. Only the visitor's
 * star moves: a press near it starts a drag, a double tap or double click on
 * open sky sends it gliding there, and the arrow keys nudge it. Hovering a
 * star updates the tooltip.
 */
export function useSkyInput({
  canvasRef,
  storeRef,
  sceneRef,
  requestDraw,
  syncTooltip,
  cancelVisitStarAnimations,
  moveVisitStar,
  flushPosition,
}: SkyInputOptions) {
  const [isDraggingVisitStar, setIsDraggingVisitStar] = useState(false)
  const tooltipTimeout = useRef<number | null>(null)
  const grabOffsetRef = useRef({ dx: 0, dy: 0 })
  const lastTapRef = useRef<{ time: number; x: number; y: number } | null>(null)

  /** Convert a client position to sky coordinates, clamped to 0..1. */
  const getCanvasPoint = useCallback((clientX: number, clientY: number) => {
    const canvas = canvasRef.current
    if (!canvas) return null
    const rect = canvas.getBoundingClientRect()
    return {
      x: clamp01((clientX - rect.left) / rect.width),
      y: clamp01((clientY - rect.top) / rect.height),
    }
  }, [canvasRef])

  // Double-click or double-tap on open sky. The star's data moves at once and
  // syncs, and only the drawing is tweened. The star lands with a pulse.
  const flyVisitStarTo = useCallback((clientX: number, clientY: number) => {
    const scene = sceneRef.current
    const point = getCanvasPoint(clientX, clientY)
    const star = scene.visitStar
    if (!point || !star) return
    const from = getRenderPosition(scene, star, performance.now())
    cancelVisitStarAnimations()
    moveVisitStar(point)

    const motionKey = getMotionKey(star)
    if (!scene.reducedMotion && motionKey) {
      const distance = Math.hypot(point.x - from.x, point.y - from.y)
      scene.motions.set(motionKey, {
        fromX: from.x,
        fromY: from.y,
        toX: point.x,
        toY: point.y,
        startedAt: performance.now(),
        // From 260 ms for a short hop up to 650 ms across the sky.
        duration: Math.min(650, Math.max(260, distance * 900)),
        landPulse: true,
      })
    }
    requestDraw()
  }, [cancelVisitStarAnimations, getCanvasPoint, moveVisitStar, requestDraw, sceneRef])

  const endDrag = useCallback((e: React.PointerEvent<HTMLCanvasElement>, emitPulse: boolean) => {
    const scene = sceneRef.current
    scene.dragging = false
    setIsDraggingVisitStar(false)
    flushPosition()
    if (emitPulse) {
      const star = scene.visitStar
      if (star) pushEffect(scene, 'pulse', star.x, star.y, star.color)
    }
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
    requestDraw()
  }, [flushPosition, requestDraw, sceneRef])

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return
    const scene = sceneRef.current
    const star = scene.visitStar
    const canvas = canvasRef.current
    if (!star || !canvas || scene.awaitingEntrance || scene.flight) return
    const point = getCanvasPoint(e.clientX, e.clientY)
    if (!point) return

    // Only a press on or near the star picks it up. A press anywhere else is a
    // tap, which pointerup checks for a double tap.
    const rect = canvas.getBoundingClientRect()
    const renderPoint = getRenderPosition(scene, star, performance.now())
    const distancePx = Math.hypot(
      (point.x - renderPoint.x) * rect.width,
      (point.y - renderPoint.y) * rect.height,
    )
    const grabRadius = e.pointerType === 'touch' ? GRAB_RADIUS_TOUCH_PX : GRAB_RADIUS_MOUSE_PX
    if (distancePx > grabRadius) return

    e.preventDefault()
    cancelVisitStarAnimations()
    // Keep the offset between the pointer and the star's centre, so the star
    // does not jump to centre itself on the pointer.
    const heldPoint = { x: clamp01(renderPoint.x), y: clamp01(renderPoint.y) }
    grabOffsetRef.current = {
      dx: heldPoint.x - point.x,
      dy: heldPoint.y - point.y,
    }
    moveVisitStar(heldPoint)
    scene.dragging = true
    setIsDraggingVisitStar(true)
    e.currentTarget.setPointerCapture(e.pointerId)
    requestDraw()
  }

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const scene = sceneRef.current
    if (!scene.dragging) return
    e.preventDefault()
    const point = getCanvasPoint(e.clientX, e.clientY)
    if (!point || !scene.visitStar) return

    moveVisitStar({
      x: clamp01(point.x + grabOffsetRef.current.dx),
      y: clamp01(point.y + grabOffsetRef.current.dy),
    })
  }

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const scene = sceneRef.current
    if (scene.dragging) {
      endDrag(e, true)
      return
    }

    if (e.button !== 0 || !scene.visitStar || scene.awaitingEntrance || scene.flight) {
      return
    }
    const now = performance.now()
    const lastTap = lastTapRef.current
    lastTapRef.current = { time: now, x: e.clientX, y: e.clientY }
    if (
      lastTap &&
      now - lastTap.time < DOUBLE_TAP_WINDOW_MS &&
      Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < DOUBLE_TAP_RADIUS_PX
    ) {
      lastTapRef.current = null
      flyVisitStarTo(e.clientX, e.clientY)
    }
  }

  // A cancelled gesture, such as the browser taking the touch for a scroll,
  // ends the drag without the release pulse.
  const handlePointerCancel = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!sceneRef.current.dragging) return
    endDrag(e, false)
  }

  const handleCanvasKeyDown = useCallback((event: React.KeyboardEvent<HTMLCanvasElement>) => {
    const star = sceneRef.current.visitStar
    if (!star) return
    const step = event.shiftKey ? 0.05 : 0.015
    const directions: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    }
    const direction = directions[event.key]
    if (!direction) return
    event.preventDefault()
    // Cancel any entrance or glide first. The star is then drawn at its data
    // position, which the step starts from.
    cancelVisitStarAnimations()
    moveVisitStar({
      x: clamp01(star.x + direction[0]),
      y: clamp01(star.y + direction[1]),
    })
  }, [cancelVisitStarAnimations, moveVisitStar, sceneRef])

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current
    if (!canvas) return
    const rect = canvas.getBoundingClientRect()
    const mx = (e.clientX - rect.left) / rect.width
    const my = (e.clientY - rect.top) / rect.height

    if (tooltipTimeout.current) {
      clearTimeout(tooltipTimeout.current)
      tooltipTimeout.current = null
    }

    const scene = sceneRef.current
    const found = findStarAt(
      storeRef.current.stars,
      scene,
      mx,
      my,
      rect.width,
      rect.height,
      performance.now(),
    )
    if (found !== scene.hovered) {
      scene.hovered = found
      syncTooltip(found)
      requestDraw()
    }
  }

  const handleMouseLeave = () => {
    tooltipTimeout.current = window.setTimeout(() => {
      sceneRef.current.hovered = null
      syncTooltip(null)
      requestDraw()
    }, TOOLTIP_HIDE_DELAY_MS)
  }

  useEffect(() => {
    return () => {
      if (tooltipTimeout.current !== null) {
        window.clearTimeout(tooltipTimeout.current)
        tooltipTimeout.current = null
      }
    }
  }, [])

  return {
    isDraggingVisitStar,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    handlePointerCancel,
    handleCanvasKeyDown,
    handleMouseMove,
    handleMouseLeave,
  }
}
