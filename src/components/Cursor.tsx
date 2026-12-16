import { useEffect, useRef } from 'react'
import { coveredBySketchbook, onSketchbookCover } from './hero/heroCover'
import { applyNativeCursorSuppression, clearNativeCursorSuppression, shouldUseCustomCursor } from '../utils/nativeCursor'

/** The reticle's dark underlay, drawn 1 px wider each side under its cross, ring, and dot. */
const UNDERLAY = 'rgba(0, 0, 0, 0.55)'

export default function Cursor() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const pos = useRef({ x: -100, y: -100 })
  const ringPos = useRef({ x: -100, y: -100 })
  const visible = useRef(false)
  const hovering = useRef(false)
  const clicking = useRef(false)
  const clickProgress = useRef(0)
  const clickImpulse = useRef(0)
  const rotation = useRef(0)
  const trailPool = useRef(Array.from({ length: 12 }, () => ({ x: 0, y: 0, alpha: 0 })))
  const trailHead = useRef(0)
  const trailCount = useRef(0)

  useEffect(() => {
    const isTouchDevice = !shouldUseCustomCursor()
    if (isTouchDevice) return

    applyNativeCursorSuppression()

    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let dpr = Math.min(window.devicePixelRatio || 1, 2)
    // The canvas covers only the reticle's ink, because a full-screen backing
    // store costs tens of MiB. It spans the lagging ring and every live trail
    // point, and its origin snaps to device pixels so that moving the canvas
    // does not change rasterization.
    let w = 0
    let h = 0
    canvas.width = canvas.height = 1
    const fitInk = () => {
      let left = Math.min(pos.current.x, ringPos.current.x) - 36
      let top = Math.min(pos.current.y, ringPos.current.y) - 36
      let right = Math.max(pos.current.x, ringPos.current.x) + 36
      let bottom = Math.max(pos.current.y, ringPos.current.y) + 36
      for (const point of trailPool.current) {
        if (point.alpha < 0.02) continue
        left = Math.min(left, point.x - 3)
        top = Math.min(top, point.y - 3)
        right = Math.max(right, point.x + 3)
        bottom = Math.max(bottom, point.y + 3)
      }
      left = Math.floor(left * dpr) / dpr
      top = Math.floor(top * dpr) / dpr
      // Bucket the backing dimensions to avoid reallocating for subpixel easing.
      const nextW = Math.ceil((right - left) * dpr / 64) * 64
      const nextH = Math.ceil((bottom - top) * dpr / 64) * 64
      if (nextW !== w || nextH !== h) {
        w = nextW
        h = nextH
        canvas.width = w
        canvas.height = h
        canvas.style.width = `${w / dpr}px`
        canvas.style.height = `${h / dpr}px`
      }
      canvas.style.transform = `translate3d(${left}px, ${top}px, 0)`
      ctx.setTransform(dpr, 0, 0, dpr, -left * dpr, -top * dpr)
    }
    const resize = () => { dpr = Math.min(window.devicePixelRatio || 1, 2) }

    let frame = 0
    let lastTime = 0

    const hasActiveEffects = () =>
      visible.current ||
      trailPool.current.some(point => point.alpha >= 0.02) ||
      clickProgress.current > 0.01 ||
      clickImpulse.current > 0.01

    const requestTick = () => {
      if (!frame && !document.hidden && !coveredBySketchbook()) {
        frame = requestAnimationFrame(tick)
      }
    }

    const tick = (now: number) => {
      frame = 0
      const elapsed = lastTime === 0 ? 16.67 : now - lastTime
      const dt = Math.min(elapsed / 16.67, 3)
      lastTime = now

      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, canvas.width, canvas.height)

      if (!hasActiveEffects()) {
        lastTime = 0
        return
      }

      const dx = pos.current.x - ringPos.current.x
      const dy = pos.current.y - ringPos.current.y
      const follow = 1 - Math.exp(-.46 * dt)
      ringPos.current.x += dx * follow
      ringPos.current.y += dy * follow

      const px = pos.current.x
      const py = pos.current.y
      const rx = ringPos.current.x
      const ry = ringPos.current.y
      const isHover = hovering.current
      const clickTarget = clicking.current ? 1 : 0
      clickProgress.current += (clickTarget - clickProgress.current) * 0.28 * dt
      clickImpulse.current *= Math.pow(0.76, dt)
      const clickVisual = Math.max(clickProgress.current, clickImpulse.current)

      rotation.current += ((isHover ? 0.04 : 0.02) + clickVisual * 0.025) * dt

      const pool = trailPool.current
      if (visible.current) {
        const entry = pool[trailHead.current]
        entry.x = px; entry.y = py; entry.alpha = 0.5
        trailHead.current = (trailHead.current + 1) % 12
        if (trailCount.current < 12) trailCount.current++
      }
      for (let i = 0; i < trailCount.current; i++) {
        // Decay by elapsed time. A per-frame decay lingers for seconds on a
        // display throttled to a low frame rate, as in low power mode.
        pool[i].alpha *= Math.pow(0.85, dt)
      }

      fitInk()

      for (let i = 0; i < trailCount.current; i++) {
        const t = pool[i]
        if (t.alpha < 0.02) continue
        ctx.fillStyle = `rgba(0, 255, 255, ${t.alpha * 0.15})`
        ctx.beginPath()
        ctx.arc(t.x, t.y, 2, 0, Math.PI * 2)
        ctx.fill()
      }

      if (!visible.current) {
        // Finish fading the existing trail, then clear its last frame and stop.
        requestTick()
        return
      }

      const crossLen = (isHover ? 16 : 14) + clickVisual * 5
      const crossGap = (isHover ? 10 : 8) + clickVisual * 2
      const crossAlpha = (isHover ? 0.4 : 0.2) + clickVisual * 0.15
      const crossWidth = 0.8 + clickVisual * 0.6

      ctx.beginPath()
      ctx.moveTo(px - crossLen - crossGap, py)
      ctx.lineTo(px - crossGap, py)
      ctx.moveTo(px + crossGap, py)
      ctx.lineTo(px + crossLen + crossGap, py)
      ctx.moveTo(px, py - crossLen - crossGap)
      ctx.lineTo(px, py - crossGap)
      ctx.moveTo(px, py + crossGap)
      ctx.lineTo(px, py + crossLen + crossGap)
      // A dark underlay keeps the reticle readable over light surfaces, such as the bright parts of a journey's 3D
      // world. On the site's near-black pages it does not show.
      ctx.strokeStyle = UNDERLAY
      ctx.lineWidth = crossWidth + 2
      ctx.stroke()
      ctx.strokeStyle = `rgba(0, 255, 255, ${crossAlpha})`
      ctx.lineWidth = crossWidth
      ctx.stroke()

      const bracketSize = 3
      ctx.strokeStyle = `rgba(0, 255, 255, ${crossAlpha * 0.7})`
      ctx.lineWidth = 0.6
      ctx.beginPath()
      ctx.moveTo(px - bracketSize, py - crossLen - crossGap)
      ctx.lineTo(px, py - crossLen - crossGap)
      ctx.lineTo(px, py - crossLen - crossGap + bracketSize)
      ctx.moveTo(px + bracketSize, py + crossLen + crossGap)
      ctx.lineTo(px, py + crossLen + crossGap)
      ctx.lineTo(px, py + crossLen + crossGap - bracketSize)
      ctx.moveTo(px - crossLen - crossGap, py - bracketSize)
      ctx.lineTo(px - crossLen - crossGap, py)
      ctx.lineTo(px - crossLen - crossGap + bracketSize, py)
      ctx.moveTo(px + crossLen + crossGap, py + bracketSize)
      ctx.lineTo(px + crossLen + crossGap, py)
      ctx.lineTo(px + crossLen + crossGap - bracketSize, py)
      ctx.stroke()

      const ringRadius = (isHover ? 21 : 18) - clickProgress.current * 7 + clickImpulse.current * 4
      const segments = 8
      const segmentAngle = (Math.PI * 2) / segments
      const gapRatio = 0.35
      const ringWidth = (isHover ? 1.8 : 1.2) + clickVisual * 0.8

      ctx.beginPath()
      for (let i = 0; i < segments; i++) {
        const startAngle = rotation.current + i * segmentAngle
        const endAngle = startAngle + segmentAngle * (1 - gapRatio)
        ctx.arc(rx, ry, ringRadius, startAngle, endAngle)
        ctx.moveTo(rx + Math.cos(endAngle) * ringRadius, ry + Math.sin(endAngle) * ringRadius)
      }
      ctx.strokeStyle = UNDERLAY
      ctx.lineWidth = ringWidth + 2
      ctx.stroke()
      ctx.strokeStyle = `rgba(0, 255, 255, ${(isHover ? 0.6 : 0.35) + clickVisual * 0.25})`
      ctx.lineWidth = ringWidth
      ctx.stroke()

      if (!clicking.current) {
        const outerRadius = isHover ? 27 : 24
        ctx.strokeStyle = `rgba(0, 255, 255, ${isHover ? 0.2 : 0.1})`
        ctx.lineWidth = 0.6
        const outerSegments = 12
        const outerSegAngle = (Math.PI * 2) / outerSegments

        ctx.beginPath()
        for (let i = 0; i < outerSegments; i++) {
          const startAngle = -rotation.current * 0.7 + i * outerSegAngle
          const endAngle = startAngle + outerSegAngle * 0.4
          ctx.arc(rx, ry, outerRadius, startAngle, endAngle)
          ctx.moveTo(rx + Math.cos(endAngle) * outerRadius, ry + Math.sin(endAngle) * outerRadius)
        }
        ctx.stroke()
      }

      const tickRadius = (isHover ? 21 : 18) + clickVisual * 2
      const tickLength = 3 + clickVisual * 1.5
      ctx.strokeStyle = `rgba(0, 255, 255, ${(isHover ? 0.3 : 0.15) + clickVisual * 0.12})`
      ctx.lineWidth = 0.5 + clickVisual * 0.35
      ctx.beginPath()
      for (let i = 0; i < 4; i++) {
        const angle = rotation.current * 0.5 + (i * Math.PI) / 2
        const innerX = rx + Math.cos(angle) * (tickRadius - tickLength)
        const innerY = ry + Math.sin(angle) * (tickRadius - tickLength)
        const outerX = rx + Math.cos(angle) * (tickRadius + tickLength)
        const outerY = ry + Math.sin(angle) * (tickRadius + tickLength)
        ctx.moveTo(innerX, innerY)
        ctx.lineTo(outerX, outerY)
      }
      ctx.stroke()

      const dotSize = (isHover ? 4 : 3) + clickVisual * 1.4
      const dotGlow = ctx.createRadialGradient(px, py, 0, px, py, dotSize * 4)
      dotGlow.addColorStop(0, `rgba(0, 255, 255, ${(isHover ? 0.5 : 0.3) + clickVisual * 0.18})`)
      dotGlow.addColorStop(0.5, `rgba(0, 255, 255, ${(isHover ? 0.15 : 0.08) + clickVisual * 0.12})`)
      dotGlow.addColorStop(1, 'rgba(0, 255, 255, 0)')
      ctx.fillStyle = dotGlow
      ctx.beginPath()
      ctx.arc(px, py, dotSize * 4, 0, Math.PI * 2)
      ctx.fill()

      ctx.fillStyle = UNDERLAY
      ctx.beginPath()
      ctx.arc(px, py, dotSize + 1.2, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = isHover ? '#ffffff' : 'rgba(0, 255, 255, 0.9)'
      ctx.beginPath()
      ctx.arc(px, py, dotSize, 0, Math.PI * 2)
      ctx.fill()

      ctx.fillStyle = '#ffffff'
      ctx.beginPath()
      ctx.arc(px, py, 1, 0, Math.PI * 2)
      ctx.fill()

      if (hasActiveEffects()) {
        requestTick()
      }
    }

    const onMove = (e: MouseEvent) => {
      pos.current.x = e.clientX
      pos.current.y = e.clientY
      if (!visible.current) {
        visible.current = true
        ringPos.current.x = pos.current.x
        ringPos.current.y = pos.current.y
      }
      requestTick()
    }

    const onLeave = () => {
      visible.current = false
      hovering.current = false
      clicking.current = false
      requestTick()
    }

    const reinforceCursorSuppression = () => {
      applyNativeCursorSuppression()
    }

    const onDown = () => {
      clicking.current = true
      clickImpulse.current = 1
      requestTick()
    }

    const onUp = () => {
      clicking.current = false
      requestTick()
    }

    // A control marked data-quiet-cursor gives no sign under the pointer. The hero's hidden entrance uses it.
    const interactiveAt = (e: MouseEvent) => {
      const control = (e.target as HTMLElement).closest('a, button, input, textarea, [data-cursor]')
      return control && !control.hasAttribute('data-quiet-cursor')
    }

    const onOver = (e: MouseEvent) => {
      if (interactiveAt(e)) hovering.current = true
    }

    const onOut = (e: MouseEvent) => {
      if (interactiveAt(e)) hovering.current = false
    }

    const handleVisibility = () => {
      if (document.hidden || coveredBySketchbook()) {
        cancelAnimationFrame(frame)
        frame = 0
      } else {
        lastTime = 0
        if (hasActiveEffects()) {
          requestTick()
        }
      }
    }

    const stopWatchingCover = onSketchbookCover(handleVisibility)
    let resizeTimer: ReturnType<typeof setTimeout> | null = null
    const debouncedResize = () => {
      if (resizeTimer) clearTimeout(resizeTimer)
      resizeTimer = setTimeout(resize, 150)
    }
    window.addEventListener('resize', debouncedResize)
    window.addEventListener('focus', reinforceCursorSuppression, { passive: true })
    window.addEventListener('mouseenter', reinforceCursorSuppression, { passive: true })
    window.addEventListener('pageshow', reinforceCursorSuppression, { passive: true })
    window.addEventListener('blur', onLeave)
    // Pointer events cover ordinary mouse movement and pointer-captured drags.
    // dragover covers a native drag, which sends no pointer events.
    window.addEventListener('pointermove', onMove as EventListener, { passive: true })
    window.addEventListener('dragover', onMove as EventListener, { passive: true })
    document.addEventListener('mouseleave', onLeave, { passive: true })
    document.addEventListener('mousedown', onDown, { passive: true })
    document.addEventListener('mouseup', onUp, { passive: true })
    document.addEventListener('mouseover', onOver, { passive: true })
    document.addEventListener('mouseout', onOut, { passive: true })
    document.addEventListener('visibilitychange', handleVisibility)

    return () => {
      cancelAnimationFrame(frame)
      frame = 0
      if (resizeTimer) clearTimeout(resizeTimer)
      window.removeEventListener('resize', debouncedResize)
      window.removeEventListener('focus', reinforceCursorSuppression)
      window.removeEventListener('mouseenter', reinforceCursorSuppression)
      window.removeEventListener('pageshow', reinforceCursorSuppression)
      window.removeEventListener('blur', onLeave)
      window.removeEventListener('pointermove', onMove as EventListener)
      window.removeEventListener('dragover', onMove as EventListener)
      document.removeEventListener('mouseleave', onLeave)
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('mouseup', onUp)
      document.removeEventListener('mouseover', onOver)
      document.removeEventListener('mouseout', onOut)
      document.removeEventListener('visibilitychange', handleVisibility)
      stopWatchingCover()
      clearNativeCursorSuppression()
    }
  }, [])

  return (
    <canvas
      ref={canvasRef}
      className="cursor-canvas"
      aria-hidden="true"
    />
  )
}
