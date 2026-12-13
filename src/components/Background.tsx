import { useEffect, useRef } from 'react'
import { useGyroscope } from '../context/GyroscopeContext'
import { getScrollProgress, onScroll } from '../scroll/scrollSignal'
import { isHeroCovering, onHeroCover } from './hero/heroCover'
import { acquireLink, releaseLink } from './background/link'
import { getPerformanceProfile } from './background/profile'
import type { BackgroundMessage } from './background/protocol'

const spawnWorker = () =>
  typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined'
    ? new Worker(new URL('./background/background.worker.ts', import.meta.url), { type: 'module' })
    : null

// The inline renderer is a separate chunk, so first paint does not wait on
// it. On the home page the hero's opaque terminal covers the canvas while it
// loads.
const loadRenderer = () => import('./background/renderer')

const coveredBySketchbook = () => {
  // The sketchbook overlay is opaque from its first frame. The page sets
  // sketchbook-returning before the overlay starts to lift.
  const classes = document.documentElement.classList
  return classes.contains('sketchbook-mode') && !classes.contains('sketchbook-returning')
}

/**
 * The page background canvas. This component owns everything that needs the
 * DOM (sizing, input, visibility, what covers the canvas) and sends it as
 * messages to the renderer, which draws in a worker on an OffscreenCanvas
 * when the browser supports one and on the main thread otherwise.
 */
export default function Background() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const postRef = useRef<((message: BackgroundMessage) => void) | null>(null)
  const gyro = useGyroscope()

  useEffect(() => {
    if (!gyro.permitted) return
    return gyro.subscribe((x, y) => {
      postRef.current?.({ type: 'gyro', x, y })
    })
  }, [gyro, gyro.permitted])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const link = acquireLink(canvas, { reducedMotion: prefersReduced, spawnWorker, loadRenderer })
    const post = (message: BackgroundMessage) => link.post(message)
    postRef.current = post

    let w = window.innerWidth
    let h = window.innerHeight
    let stableCompactHeight = h
    let profile = getPerformanceProfile()

    const resize = () => {
      const nextW = window.innerWidth
      const nextH = window.innerHeight
      const nextProfile = getPerformanceProfile()
      // A phone's toolbar sliding in or out changes the viewport height and
      // nothing else. The canvas keeps the tallest height seen, so it does
      // not shrink and grow with the toolbar.
      const compactChromeShift =
        nextProfile.isCompact &&
        profile.isCompact &&
        Math.abs(nextW - w) < 12 &&
        Math.abs(nextH - stableCompactHeight) < 160

      w = nextW
      if (compactChromeShift) {
        stableCompactHeight = Math.max(stableCompactHeight, nextH)
        h = stableCompactHeight
      } else {
        h = nextH
        stableCompactHeight = nextH
      }
      profile = nextProfile
      canvas.style.width = `${w}px`
      canvas.style.height = `${h}px`
      post({ type: 'resize', width: w, height: h, profile })
    }

    let resizeTimer: ReturnType<typeof setTimeout> | null = null
    const debouncedResize = () => {
      if (resizeTimer) clearTimeout(resizeTimer)
      resizeTimer = setTimeout(resize, 250)
    }

    resize()
    window.addEventListener('resize', debouncedResize)

    const release = () => {
      if (resizeTimer) clearTimeout(resizeTimer)
      window.removeEventListener('resize', debouncedResize)
      postRef.current = null
      releaseLink(canvas)
    }

    // With reduced motion the renderer paints one static frame and takes no input.
    if (prefersReduced) return release

    // While something opaque spans the viewport the canvas cannot be seen, so
    // the renderer keeps simulating but stops painting. heroCovering follows
    // the cover signal in heroCover.ts (the hero's terminal sheet or a pinned
    // chapter stage), and sketchbookCovering the sketchbook overlay.
    let heroCovering = isHeroCovering()
    let sketchbookCovering = coveredBySketchbook()
    let covered = false
    const syncCovered = () => {
      const next = heroCovering || sketchbookCovering
      if (next === covered) return
      covered = next
      post({ type: 'covered', covered })
    }
    const stopHeroCover = onHeroCover((covering) => {
      heroCovering = covering
      syncCovered()
    })
    // While a chapter stage is pinned (teardown-pinned on the root element) the pointer does not reach the
    // graph, so no halo is lit when the background fades back in after the stage unpins.
    const pinnedByTeardown = () => document.documentElement.classList.contains('teardown-pinned')
    let calm = pinnedByTeardown()
    const classObserver = new MutationObserver(() => {
      sketchbookCovering = coveredBySketchbook()
      syncCovered()
      const next = pinnedByTeardown()
      if (next && !calm) post({ type: 'leave' })
      calm = next
    })
    classObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    syncCovered()

    let progress = getScrollProgress()
    if (progress !== 0) post({ type: 'scroll', progress })
    const stopScroll = onScroll((next) => {
      if (next === progress) return
      progress = next
      post({ type: 'scroll', progress })
    })

    const onMove = (e: PointerEvent) => { if (!calm) post({ type: 'pointer', x: e.clientX, y: e.clientY }) }
    const onLeave = () => post({ type: 'leave' })
    const onPointerDown = (e: PointerEvent) => { if (!calm) post({ type: 'interact', x: e.clientX, y: e.clientY }) }
    const onPointerUp = () => post({ type: 'end' })
    const onTouchStart = (e: TouchEvent) => {
      const t = e.touches[0]
      if (t && !calm) post({ type: 'interact', x: t.clientX, y: t.clientY })
    }
    const onTouchEnd = () => post({ type: 'end' })
    const handleVisibility = () => post({ type: 'hidden', hidden: document.hidden })

    document.addEventListener('pointermove', onMove, { passive: true })
    document.addEventListener('pointerleave', onLeave, { passive: true })
    document.addEventListener('pointerdown', onPointerDown, { passive: true })
    document.addEventListener('pointerup', onPointerUp, { passive: true })
    document.addEventListener('touchstart', onTouchStart, { passive: true })
    document.addEventListener('touchend', onTouchEnd, { passive: true })
    document.addEventListener('touchcancel', onTouchEnd, { passive: true })
    document.addEventListener('visibilitychange', handleVisibility)

    return () => {
      document.removeEventListener('pointermove', onMove)
      document.removeEventListener('pointerleave', onLeave)
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('pointerup', onPointerUp)
      document.removeEventListener('touchstart', onTouchStart)
      document.removeEventListener('touchend', onTouchEnd)
      document.removeEventListener('touchcancel', onTouchEnd)
      document.removeEventListener('visibilitychange', handleVisibility)
      stopHeroCover()
      stopScroll()
      classObserver.disconnect()
      release()
    }
  }, [])

  return (
    <div className="background" aria-hidden="true">
      <canvas ref={canvasRef} className="background__canvas" />
    </div>
  )
}
