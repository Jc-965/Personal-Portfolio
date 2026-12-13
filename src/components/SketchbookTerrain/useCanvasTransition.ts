import { useEffect, useRef, type RefObject } from 'react'

interface CanvasTransitionOptions<Scene> {
  /** Length of the animation in seconds. */
  duration: number
  /** Runs once, when the animation ends or when the visitor clicks the canvas to skip it. */
  onComplete: () => void
  /** Sizes the canvas and builds what `draw` needs. Runs on mount and on every window resize. */
  layout: (canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D) => Scene
  /** Paints one frame. Sizes are in CSS pixels and `elapsed` is in seconds since the first frame. */
  draw: (ctx: CanvasRenderingContext2D, scene: Scene, width: number, height: number, elapsed: number) => void
}

/**
 * Plays a full-screen 2D canvas animation once, for the sketchbook's entry and exit. `layout` and `draw` must keep
 * their identity between renders, since a change restarts the effect. The start time and the finished flag are
 * refs, so a restart continues the same animation instead of playing it again.
 */
export function useCanvasTransition<Scene>(
  canvasRef: RefObject<HTMLCanvasElement | null>,
  { duration, onComplete, layout, draw }: CanvasTransitionOptions<Scene>,
) {
  const startRef = useRef(0)
  const doneRef = useRef(false)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let scene = layout(canvas, ctx)
    const resize = () => {
      scene = layout(canvas, ctx)
    }
    window.addEventListener('resize', resize)

    let raf: number
    const animate = (ts: number) => {
      if (!startRef.current) startRef.current = ts
      const elapsed = (ts - startRef.current) / 1000

      draw(ctx, scene, window.innerWidth, window.innerHeight, elapsed)

      if (elapsed >= duration && !doneRef.current) {
        doneRef.current = true
        onComplete()
      }

      if (!doneRef.current) {
        raf = requestAnimationFrame(animate)
      }
    }

    raf = requestAnimationFrame(animate)

    const handleClick = () => {
      if (doneRef.current) return
      doneRef.current = true
      cancelAnimationFrame(raf)
      onComplete()
    }
    canvas.addEventListener('click', handleClick)

    return () => {
      cancelAnimationFrame(raf)
      canvas.removeEventListener('click', handleClick)
      window.removeEventListener('resize', resize)
    }
  }, [canvasRef, draw, duration, layout, onComplete])
}
