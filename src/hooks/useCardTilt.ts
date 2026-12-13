import { useEffect, useRef } from 'react'
import { useReducedMotion } from 'framer-motion'
import { useGyroscope } from '../context/GyroscopeContext'
import useIsPhone from './useIsPhone'

interface TiltOptions {
  /** Rotation at the element's edges, in degrees. */
  max: number
  /** Perspective distance baked into the element's transform, in px. */
  perspective: number
}

/** Pixels the element shifts at full device tilt. */
const GYRO_SHIFT = 6

/**
 * 3D tilt for a card. The pointer tilts it on viewports wider than a phone. At phone width the device's tilt
 * does, when GyroscopeContext supplies it. Reduced motion turns both off.
 *
 * Returns a ref for the tilting element and the mouse handlers to spread onto it.
 */
export default function useCardTilt({ max, perspective }: TiltOptions) {
  const ref = useRef<HTMLElement>(null)
  const rafRef = useRef(0)
  const rectRef = useRef<DOMRect | null>(null)
  const gyro = useGyroscope()
  const isPhone = useIsPhone()
  const reducedMotion = useReducedMotion()
  const persp = `perspective(${perspective}px) `

  useEffect(() => () => cancelAnimationFrame(rafRef.current), [])

  useEffect(() => {
    const el = ref.current
    if (!el || reducedMotion || !isPhone || !gyro.permitted) return

    return gyro.subscribe((gx, gy) => {
      el.style.transform =
        `${persp}rotateX(${gy * -max}deg) rotateY(${gx * max}deg) ` +
        `translate(${gx * GYRO_SHIFT}px, ${gy * GYRO_SHIFT * 0.7}px)`
    })
  }, [gyro, isPhone, max, persp, reducedMotion])

  useEffect(() => {
    if (reducedMotion) {
      cancelAnimationFrame(rafRef.current)
      if (ref.current) ref.current.style.transform = ''
    }
  }, [reducedMotion])

  // The rect is measured once per hover, so pointer moves do not force layout.
  const updateRect = () => {
    if (!reducedMotion && !isPhone && ref.current) {
      rectRef.current = ref.current.getBoundingClientRect()
    }
  }

  const onMouseMove = (e: React.MouseEvent) => {
    if (reducedMotion || isPhone || !ref.current) return
    cancelAnimationFrame(rafRef.current)
    const el = ref.current
    const rect = rectRef.current ?? el.getBoundingClientRect()
    rectRef.current = rect
    rafRef.current = requestAnimationFrame(() => {
      const x = Math.max(-1, Math.min(1, ((e.clientX - rect.left) / rect.width - 0.5) * 2))
      const y = Math.max(-1, Math.min(1, ((e.clientY - rect.top) / rect.height - 0.5) * 2))
      el.style.transform = `${persp}rotateX(${y * -max}deg) rotateY(${x * max}deg)`
    })
  }

  const onMouseLeave = () => {
    cancelAnimationFrame(rafRef.current)
    rectRef.current = null
    if (ref.current) ref.current.style.transform = reducedMotion ? '' : `${persp}rotateX(0deg) rotateY(0deg)`
  }

  return { ref, tiltProps: { onMouseEnter: updateRect, onMouseMove, onMouseLeave } }
}
