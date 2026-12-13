import { useEffect, useRef } from 'react'
import { GLYPH_RAMP } from './hero/world'
import { lenisRef } from '../scroll/lenisRef'
import { pageScrollY } from '../scroll/scrollSignal'

/** Height of one rail cell in CSS px. It matches the cell height in scroll-rail.css. */
const ROW = 11
/** Dimmer cells drawn on each side of the viewport segment. */
const TAIL = 4
/**
 * How long the ripple keeps running after the rail hides, in milliseconds. It must cover the .45s opacity fade in
 * scroll-rail.css, so the ripple never freezes while the rail is still visible.
 */
const FADE_MS = 500

const clamp01 = (value: number) => Math.min(1, Math.max(0, value))

/**
 * The page's scrollbar, drawn as a column of the hero's glyphs: a hairline track, a bright segment for the
 * viewport, and a dimmer tail on each side of it. Dragging the segment scrubs the page and pressing the track
 * jumps there. The rail is hidden over the hero. It is aria-hidden because it only mirrors native scrolling,
 * which keyboards and assistive technology keep using.
 */
export default function ScrollRail() {
  const railRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const rail = railRef.current
    if (!rail) return
    const column = rail.querySelector<HTMLElement>('.scroll-rail__cells')
    if (!column) return

    let cells: HTMLElement[] = []
    let states: string[] = []
    let maxScroll = 1
    let gate = 0
    let paintFrame = 0
    let shown = rail.classList.contains('is-shown')
    let idleTimer = 0
    let dragging = false
    /** Where inside the segment the pointer grabbed it, in pixels from its top. */
    let grip = 0

    const build = () => {
      const count = Math.max(1, Math.floor(rail.clientHeight / ROW))
      if (count === cells.length) return
      column.replaceChildren()
      cells = Array.from({ length: count }, () => {
        const cell = document.createElement('span')
        cell.dataset.s = 'track'
        column.appendChild(cell)
        return cell
      })
      states = cells.map(() => '')
    }

    const segment = (y = window.scrollY) => {
      const viewport = window.innerHeight
      const span = Math.min(cells.length, Math.max(3, Math.round(cells.length * viewport / (maxScroll + viewport))))
      return { span, start: clamp01(y / maxScroll) * (cells.length - span) }
    }

    const paint = () => {
      paintFrame = 0
      const count = cells.length
      if (!count) return
      // One offset for the whole paint, taken before the cell writes, so the paint forces no layout.
      const y = pageScrollY()
      const { span, start } = segment(y)
      const end = start + span - 1
      for (let i = 0; i < count; i++) {
        const outside = i < start ? start - i : i > end ? i - end : 0
        let glyph = ''
        let state = 'track'
        if (outside < 0.5) {
          glyph = GLYPH_RAMP[GLYPH_RAMP.length - 1]
          state = 'hot'
        } else if (outside <= TAIL) {
          // The tail steps down the ramp with distance from the segment.
          glyph = GLYPH_RAMP[Math.max(1, Math.round(8 - outside * 1.9))]
          state = outside <= 2 ? 'warm' : 'cool'
        }
        const key = `${state}${glyph}`
        if (states[i] === key) continue
        states[i] = key
        cells[i].textContent = glyph
        cells[i].dataset.s = state
        // The ripple runs down the segment: each lit cell lags the one above.
        cells[i].style.setProperty('--i', state === 'hot' ? String(Math.round(i - start)) : '0')
      }
      // The rail is hidden over the hero and shows once the viewport's bottom edge is 120px into Journey.
      const show = y + window.innerHeight >= gate + 120
      if (show === shown) return
      shown = show
      rail.classList.toggle('is-shown', show)
      // is-idle pauses the ripple (scroll-rail.css). It is set only after the fade has ended and cleared in the
      // frame that shows the rail, so the ripple runs whenever the rail is visible.
      window.clearTimeout(idleTimer)
      if (show) rail.classList.remove('is-idle')
      else idleTimer = window.setTimeout(() => rail.classList.add('is-idle'), FADE_MS)
    }
    const requestPaint = () => { if (!paintFrame) paintFrame = requestAnimationFrame(paint) }

    const measure = () => {
      maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight)
      const journey = document.getElementById('journey')
      gate = journey ? journey.getBoundingClientRect().top + window.scrollY : 0
      build()
      states = states.map(() => '')
      requestPaint()
    }

    // While Lenis runs it must own every move, or its easing overrides native scrolls mid-flight.
    const scrollTo = (top: number) => {
      const lenis = lenisRef.current
      if (lenis) lenis.scrollTo(top, { immediate: true })
      else window.scrollTo({ top, behavior: 'instant' })
    }
    const scrollToPointer = (event: PointerEvent) => {
      const bounds = rail.getBoundingClientRect()
      const span = segment().span * ROW
      const progress = clamp01((event.clientY - bounds.top - grip) / Math.max(1, bounds.height - span))
      scrollTo(progress * maxScroll)
    }
    const onDown = (event: PointerEvent) => {
      if (event.button !== 0) return
      event.preventDefault()
      // Capture keeps the drag alive outside the rail. A refusal must not block the jump.
      try { rail.setPointerCapture(event.pointerId) } catch { /* synthetic or stale pointer */ }
      dragging = true
      rail.classList.add('is-dragging')
      // Grabbing the segment keeps it under the pointer. Pressing the track centres the segment there.
      const { span, start } = segment()
      const offset = event.clientY - rail.getBoundingClientRect().top - start * ROW
      const onSegment = offset >= 0 && offset <= span * ROW
      grip = onSegment ? offset : (span * ROW) / 2
      if (!onSegment) scrollToPointer(event)
    }
    const onMove = (event: PointerEvent) => { if (dragging) scrollToPointer(event) }
    const onUp = (event: PointerEvent) => {
      if (!dragging) return
      dragging = false
      rail.classList.remove('is-dragging')
      if (rail.hasPointerCapture(event.pointerId)) rail.releasePointerCapture(event.pointerId)
    }

    const bodyObserver = new ResizeObserver(measure)
    bodyObserver.observe(document.body)
    window.addEventListener('scroll', requestPaint, { passive: true })
    window.addEventListener('resize', measure, { passive: true })
    window.addEventListener('pageshow', measure)
    rail.addEventListener('pointerdown', onDown)
    rail.addEventListener('pointermove', onMove)
    rail.addEventListener('pointerup', onUp)
    rail.addEventListener('pointercancel', onUp)
    rail.classList.toggle('is-idle', !shown)
    measure()

    return () => {
      if (paintFrame) cancelAnimationFrame(paintFrame)
      window.clearTimeout(idleTimer)
      bodyObserver.disconnect()
      window.removeEventListener('scroll', requestPaint)
      window.removeEventListener('resize', measure)
      window.removeEventListener('pageshow', measure)
      rail.removeEventListener('pointerdown', onDown)
      rail.removeEventListener('pointermove', onMove)
      rail.removeEventListener('pointerup', onUp)
      rail.removeEventListener('pointercancel', onUp)
    }
  }, [])

  return (
    <div ref={railRef} className="scroll-rail" aria-hidden="true" data-target-cursor="off">
      <div className="scroll-rail__cells" />
    </div>
  )
}
