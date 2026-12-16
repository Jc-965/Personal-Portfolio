import { useEffect } from 'react'
import Lenis from 'lenis'
import { getScrollVelocity, refreshScrollBounds, updateScrollSignal } from './scrollSignal'
import { lenisRef } from './lenisRef'

/** Keeps the scroll signal's range current as the document or the viewport changes size. Returns the cleanup. */
function trackScrollBounds(): () => void {
  let frame = 0
  const refresh = () => {
    if (frame) return
    frame = requestAnimationFrame((time) => {
      frame = 0
      refreshScrollBounds()
      updateScrollSignal(time)
    })
  }

  refreshScrollBounds()
  updateScrollSignal(performance.now())
  const observer = typeof ResizeObserver === 'undefined'
    ? null
    : new ResizeObserver(refresh)
  observer?.observe(document.body)
  window.addEventListener('resize', refresh, { passive: true })

  return () => {
    if (frame) cancelAnimationFrame(frame)
    observer?.disconnect()
    window.removeEventListener('resize', refresh)
  }
}

/**
 * Starts Lenis and the loop that drives it. The loop runs while the page is scrolling and sleeps once the
 * velocity reaches zero. Input, native scrolling, and scrollTo calls wake it. Returns the cleanup.
 */
function runLenis(): () => void {
  const lenis = new Lenis({ duration: 1.15, anchors: true })
  document.documentElement.classList.add('lenis-active')
  lenisRef.current = lenis
  // Dev builds expose the instance, so a script or the console can scroll the page through Lenis.
  if (import.meta.env.DEV) (window as Window & { __lenis?: unknown }).__lenis = lenis

  let rafId = 0
  const schedule = () => { if (!rafId) rafId = requestAnimationFrame(raf) }
  const raf = (time: number) => {
    rafId = 0
    lenis.raf(time)
    // Queue the next position before subscribers schedule their draws.
    // A moving pointer and a wheel gesture can then share a single paint.
    if (lenis.isScrolling === 'smooth') schedule()
    updateScrollSignal(time)
    // Publish the final zero-velocity frame before sleeping.
    if (getScrollVelocity() !== 0) schedule()
  }
  // Use the same time curve for every wheel delta, including when a gesture
  // crosses the edge of a pinned scene. Links retain the longer page travel.
  const wheelEase = (t: number) => 1 - (1 - t) ** 3
  const scrollTo = lenis.scrollTo.bind(lenis)
  lenis.scrollTo = (target, options) => {
    // Advance the idle clock before starting an ease, or the time spent
    // asleep would be applied to its first frame and jump to the target.
    if (!rafId) lenis.raf(performance.now())
    scrollTo(target, options?.programmatic === false
      ? { ...options, duration: .32, easing: wheelEase }
      : options)
    schedule()
  }
  const wake = () => {
    if (!rafId) lenis.raf(performance.now())
    schedule()
  }
  window.addEventListener('scroll', wake, { passive: true })
  window.addEventListener('pageshow', wake, { passive: true })
  schedule()

  return () => {
    cancelAnimationFrame(rafId)
    window.removeEventListener('scroll', wake)
    window.removeEventListener('pageshow', wake)
    lenisRef.current = null
    lenis.destroy()
    document.documentElement.classList.remove('lenis-active')
  }
}

/** With native scrolling, updates the scroll signal once per frame in which the page scrolled. Returns the cleanup. */
function followNativeScroll(): () => void {
  let rafId = 0
  const requestSignalUpdate = () => {
    if (rafId) return
    rafId = requestAnimationFrame((time) => {
      rafId = 0
      updateScrollSignal(time)
    })
  }

  window.addEventListener('scroll', requestSignalUpdate, { passive: true })
  window.addEventListener('pageshow', requestSignalUpdate, { passive: true })

  return () => {
    if (rafId) cancelAnimationFrame(rafId)
    window.removeEventListener('scroll', requestSignalUpdate)
    window.removeEventListener('pageshow', requestSignalUpdate)
  }
}

/**
 * The site's scroll engine. Mounted once and renders nothing.
 *
 * Devices with a fine pointer get Lenis, which eases wheel input. Lenis scrolls the real window, so
 * `position: sticky` scenes and anchor links keep working. Touch devices and reduced motion keep native scrolling.
 * Both paths update the scroll signal (scrollSignal.ts) from an animation frame.
 */
export default function ScrollProvider() {
  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const coarse = window.matchMedia('(pointer: coarse)').matches
    const stopBounds = trackScrollBounds()
    const stopScroll = reduce || coarse ? followNativeScroll() : runLenis()
    return () => {
      stopScroll()
      stopBounds()
    }
  }, [])

  return null
}
