import { useCallback, useEffect, useRef, type RefObject } from 'react'
import { drawSky } from './drawSky'
import type { SkyScene } from './skyScene'
import type { StarStore } from './starStore'

// Repaint interval for the idle twinkle, about 11 fps. The paint loop runs at
// the full frame rate while anything moves.
const TWINKLE_INTERVAL_MS = 90

interface SkyCanvasRefs {
  canvasRef: RefObject<HTMLCanvasElement | null>
  /** The canvas's container, which sets the sky's size. */
  containerRef: RefObject<HTMLDivElement | null>
  tooltipRef: RefObject<HTMLDivElement | null>
  storeRef: RefObject<StarStore>
  sceneRef: RefObject<SkyScene>
}

/**
 * Paint the sky canvas from the star store and the scene, and return
 * requestDraw. The canvas backing store follows its container's size, and an
 * idle twinkle repaints on an interval while the sky is on screen.
 */
export function useSkyCanvas({ canvasRef, containerRef, tooltipRef, storeRef, sceneRef }: SkyCanvasRefs) {
  const drawRequestRef = useRef<number | null>(null)

  // Coalesce pointer, resize, and realtime updates into one paint per frame.
  // The loop keeps requesting frames while drawSky reports motion.
  const requestDraw = useCallback(() => {
    if (drawRequestRef.current !== null) return
    const paint = (timestamp: number) => {
      drawRequestRef.current = null
      const container = containerRef.current
      const ctx = canvasRef.current?.getContext('2d')
      if (!container || !ctx) return
      const rect = container.getBoundingClientRect()
      const isAnimating = drawSky(
        ctx,
        rect.width,
        rect.height,
        timestamp,
        storeRef.current.stars,
        sceneRef.current,
        tooltipRef.current,
      )
      if (isAnimating) drawRequestRef.current = window.requestAnimationFrame(paint)
    }
    drawRequestRef.current = window.requestAnimationFrame(paint)
  }, [canvasRef, containerRef, tooltipRef, storeRef, sceneRef])

  // Size the canvas backing store to its container, at up to 2x pixel density.
  useEffect(() => {
    const canvas = canvasRef.current
    const container = containerRef.current
    if (!canvas || !container) return
    const resize = () => {
      const rect = container.getBoundingClientRect()
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      canvas.width = rect.width * dpr
      canvas.height = rect.height * dpr
      canvas.style.width = `${rect.width}px`
      canvas.style.height = `${rect.height}px`
      const ctx = canvas.getContext('2d')
      if (ctx) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.scale(dpr, dpr) }
      requestDraw()
    }
    resize()
    const resizeObserver = new ResizeObserver(resize)
    resizeObserver.observe(container)
    return () => resizeObserver.disconnect()
  }, [canvasRef, containerRef, requestDraw])

  // Idle twinkle: request a repaint on an interval while the sky is on screen
  // and the tab is visible. Nothing runs when the sky is off screen, the tab
  // is hidden, or reduced motion is set.
  useEffect(() => {
    if (sceneRef.current.reducedMotion) return
    const container = containerRef.current
    if (!container) return

    let interval: number | null = null
    let onScreen = false
    const start = () => {
      if (interval === null && onScreen && !document.hidden) {
        interval = window.setInterval(requestDraw, TWINKLE_INTERVAL_MS)
      }
    }
    const stop = () => {
      if (interval !== null) {
        window.clearInterval(interval)
        interval = null
      }
    }
    const observer = new IntersectionObserver(entries => {
      onScreen = entries[0]?.isIntersecting ?? false
      if (onScreen) start()
      else stop()
    }, { rootMargin: '60px' })
    observer.observe(container)
    const handleVisibility = () => {
      if (document.hidden) stop()
      else start()
    }
    document.addEventListener('visibilitychange', handleVisibility)
    return () => {
      stop()
      observer.disconnect()
      document.removeEventListener('visibilitychange', handleVisibility)
    }
  }, [sceneRef, containerRef, requestDraw])

  // Stop the paint loop on unmount.
  useEffect(() => {
    return () => {
      if (drawRequestRef.current !== null) {
        window.cancelAnimationFrame(drawRequestRef.current)
        drawRequestRef.current = null
      }
    }
  }, [])

  return requestDraw
}
