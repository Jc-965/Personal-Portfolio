import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

/** Share of the remaining distance the published tilt covers each frame. */
const LERP = 0.18
/** Low-pass factor applied to each orientation reading, which removes sensor noise and jumps. */
const INPUT_SMOOTH = 0.25
/** Degrees of device tilt that map to a full deflection of 1. */
const MAX_TILT = 35
/** Scale of the published tilt, so a full deflection publishes 0.72. */
const OUTPUT_SCALE = 0.72
/** Front-to-back angle (beta), in degrees, that maps to zero tilt. */
const NEUTRAL_BETA = 30

type TiltListener = (x: number, y: number) => void

interface GyroValue {
  /** Whether this device supplies tilt. Listeners are never called when it is false. */
  permitted: boolean
  /** Calls `listener` every frame with the smoothed tilt on each axis. Returns the function that unsubscribes. */
  subscribe: (listener: TiltListener) => () => void
}

const GyroscopeContext = createContext<GyroValue>({
  permitted: false,
  subscribe: () => () => {},
})

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max)

/**
 * Tilt is read only on touch devices that report a desktop user agent and a viewport wider than 1024px, such as a
 * touch laptop or a tablet in desktop mode. Phones and tablets with a mobile user agent are excluded. So is iOS,
 * which sends orientation events only after a permission prompt, and the site does not show one.
 */
function canReadTilt() {
  if (!('DeviceOrientationEvent' in window)) return false
  const isTouchDevice = 'ontouchstart' in window || navigator.maxTouchPoints > 0
  const isMobileUa = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
  const needsPermission = 'requestPermission' in DeviceOrientationEvent
  return isTouchDevice && !isMobileUa && window.innerWidth > 1024 && !needsPermission
}

/** Publishes the device's smoothed tilt to its subscribers: the background, the sketchbook camera, and useCardTilt. */
export function GyroscopeProvider({ children }: { children: ReactNode }) {
  const [permitted] = useState(canReadTilt)
  const listeners = useRef(new Set<TiltListener>())

  useEffect(() => {
    if (!permitted) return

    const target = { x: 0, y: 0 }
    const current = { x: 0, y: 0 }
    let frame = 0

    const onOrientation = (event: DeviceOrientationEvent) => {
      const rawX = clamp((event.gamma ?? 0) / MAX_TILT, -1, 1)
      const rawY = clamp(((event.beta ?? 0) - NEUTRAL_BETA) / MAX_TILT, -1, 1)
      target.x += (rawX - target.x) * INPUT_SMOOTH
      target.y += (rawY - target.y) * INPUT_SMOOTH
    }
    const tick = () => {
      current.x += (target.x * OUTPUT_SCALE - current.x) * LERP
      current.y += (target.y * OUTPUT_SCALE - current.y) * LERP
      listeners.current.forEach((listener) => listener(current.x, current.y))
      frame = requestAnimationFrame(tick)
    }

    window.addEventListener('deviceorientation', onOrientation, { passive: true })
    frame = requestAnimationFrame(tick)
    return () => {
      window.removeEventListener('deviceorientation', onOrientation)
      cancelAnimationFrame(frame)
    }
  }, [permitted])

  const subscribe = useCallback((listener: TiltListener) => {
    listeners.current.add(listener)
    return () => { listeners.current.delete(listener) }
  }, [])

  const value = useMemo(() => ({ permitted, subscribe }), [permitted, subscribe])

  return (
    <GyroscopeContext.Provider value={value}>
      {children}
    </GyroscopeContext.Provider>
  )
}

export function useGyroscope() {
  return useContext(GyroscopeContext)
}
