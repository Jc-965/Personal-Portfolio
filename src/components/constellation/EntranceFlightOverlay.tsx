import { useEffect, useRef, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { drawEntranceComet } from './drawSky'
import type { SkyScene } from './skyScene'

interface EntranceFlightOverlayProps {
  sceneRef: RefObject<SkyScene>
  /** The sky canvas. The landing point is read from its rect on every frame. */
  skyCanvasRef: RefObject<HTMLCanvasElement | null>
  /** Called once when the flight ends, with whether it reached the star. */
  onFinish: (landed: boolean) => void
}

/**
 * Draws the scene's flight, the visitor's star flying in from beyond the top-right
 * corner of the viewport. The sky canvas clips to its own box, so the flight
 * is drawn on a full-viewport canvas portaled to body, where no ancestor
 * transform or overflow clips it. The parent unmounts this component when
 * onFinish is called.
 */
export default function EntranceFlightOverlay({ sceneRef, skyCanvasRef, onFinish }: EntranceFlightOverlayProps) {
  const overlayRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const scene = sceneRef.current
    let frame: number | null = null

    const paint = () => {
      frame = null
      const overlay = overlayRef.current
      const flight = scene.flight
      const star = scene.visitStar
      const rect = skyCanvasRef.current?.getBoundingClientRect()
      const ctx = overlay?.getContext('2d')
      if (!overlay || !ctx || !flight || !star || !rect || rect.width === 0) {
        onFinish(false)
        return
      }

      const vw = window.innerWidth
      const vh = window.innerHeight
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      if (overlay.width !== vw * dpr || overlay.height !== vh * dpr) {
        overlay.width = vw * dpr
        overlay.height = vh * dpr
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, vw, vh)

      const now = performance.now()
      if (flight.startedAt === 0) flight.startedAt = now
      const t = (now - flight.startedAt) / flight.duration
      if (t >= 1) {
        onFinish(true)
        return
      }

      // The page can scroll during the flight, so the landing point is
      // recomputed from the sky's current rect.
      const toX = rect.left + star.x * rect.width
      const toY = rect.top + star.y * rect.height
      drawEntranceComet(ctx, flight, star.color, toX, toY, t)

      frame = window.requestAnimationFrame(paint)
    }

    frame = window.requestAnimationFrame(paint)
    return () => {
      if (frame !== null) window.cancelAnimationFrame(frame)
    }
  }, [sceneRef, skyCanvasRef, onFinish])

  return createPortal(
    <canvas ref={overlayRef} className="constellation__entrance-overlay" aria-hidden="true" />,
    document.body,
  )
}
