/**
 * Device profile for the background canvas. Read on the main thread (it needs
 * `window` and `navigator`) and handed to the renderer as plain data, so the
 * same values reach a worker unchanged.
 */

const COMPACT_BREAKPOINT = 768
const LOW_POWER_THREADS = 4
const LOW_POWER_MEMORY_GB = 4

export interface PerformanceProfile {
  isTouch: boolean
  /** The viewport is narrower than 768 CSS px. */
  isCompact: boolean
  /** A compact viewport on a touch or mobile device, as opposed to a narrow desktop window. */
  isPhone: boolean
  /** Few CPU threads or little memory. The renderer draws a simpler scene at a lower frame rate. */
  isLowPower: boolean
  /** Canvas pixels per CSS pixel, capped below the device's ratio on weaker devices. */
  dpr: number
  /** Frames per second the renderer paints. Below 60 it skips display frames. */
  targetFps: number
}

export function getPerformanceProfile(): PerformanceProfile {
  const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0
  const isMobileUa = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
  const deviceMemory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory
  const isCompact = window.innerWidth < COMPACT_BREAKPOINT
  const isPhone = isCompact && (isTouch || isMobileUa)
  const isLowPower = (navigator.hardwareConcurrency || 8) <= LOW_POWER_THREADS || (deviceMemory !== undefined && deviceMemory <= LOW_POWER_MEMORY_GB)

  return {
    isTouch,
    isCompact,
    isPhone,
    isLowPower,
    dpr: Math.min(window.devicePixelRatio || 1, isLowPower ? 1.15 : isPhone ? 1.28 : 2),
    targetFps: isLowPower ? (isCompact ? 42 : 36) : isPhone ? 56 : 60,
  }
}

/** True when a profile change would not require rebuilding the node graph. */
export function sameProfile(a: PerformanceProfile, b: PerformanceProfile) {
  return (
    a.isTouch === b.isTouch &&
    a.isCompact === b.isCompact &&
    a.isPhone === b.isPhone &&
    a.isLowPower === b.isLowPower &&
    a.dpr === b.dpr &&
    a.targetFps === b.targetFps
  )
}
