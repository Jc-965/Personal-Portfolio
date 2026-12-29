import { useEffect, useRef, useState } from 'react'
import { gsap } from 'gsap'

/** Elements the corner brackets lock onto. A link opts out with data-target-cursor="off". */
const TARGET_SELECTOR = 'a:not([data-target-cursor="off"]), button, input, textarea, [data-cursor]'
/** Seconds per revolution of the brackets while they fade out. */
const SPIN_DURATION = 2
/** Seconds the pull toward a new target takes to reach full strength. */
const HOVER_DURATION = 0.2
/** Bracket geometry in CSS px. A locked bracket sits BORDER_WIDTH outside its target's corner. */
const BORDER_WIDTH = 2
const CORNER_SIZE = 12

/** Bracket offsets from the pointer while no target is active: a small square centred on it. */
const REST_POSITIONS = [
  { x: -CORNER_SIZE * 1.5, y: -CORNER_SIZE * 1.5 },
  { x: CORNER_SIZE * 0.5, y: -CORNER_SIZE * 1.5 },
  { x: CORNER_SIZE * 0.5, y: CORNER_SIZE * 0.5 },
  { x: -CORNER_SIZE * 1.5, y: CORNER_SIZE * 0.5 },
]

/** Viewport positions of the four brackets around `target`, clockwise from the top left. */
const cornerPositionsAround = (target: Element) => {
  const rect = target.getBoundingClientRect()
  return [
    { x: rect.left - BORDER_WIDTH, y: rect.top - BORDER_WIDTH },
    { x: rect.right + BORDER_WIDTH - CORNER_SIZE, y: rect.top - BORDER_WIDTH },
    { x: rect.right + BORDER_WIDTH - CORNER_SIZE, y: rect.bottom + BORDER_WIDTH - CORNER_SIZE },
    { x: rect.left - BORDER_WIDTH, y: rect.bottom + BORDER_WIDTH - CORNER_SIZE },
  ]
}

const isMobileDevice = () => {
  const hasTouchScreen = 'ontouchstart' in window || navigator.maxTouchPoints > 0
  const isSmallScreen = window.innerWidth <= 768
  const userAgent = navigator.userAgent || navigator.vendor || ''
  const mobileRegex = /android|webos|iphone|ipad|ipod|blackberry|iemobile|opera mini/i
  const isMobileUserAgent = mobileRegex.test(userAgent.toLowerCase())
  return (hasTouchScreen && isSmallScreen) || isMobileUserAgent
}

const wrapperStyle = {
  position: 'fixed',
  top: 0,
  left: 0,
  width: 0,
  height: 0,
  pointerEvents: 'none',
  zIndex: 100000,
  mixBlendMode: 'screen',
} as const

const cornerBaseStyle = {
  position: 'absolute',
  left: 0,
  top: 0,
  width: CORNER_SIZE,
  height: CORNER_SIZE,
  border: `${BORDER_WIDTH}px solid rgba(0, 255, 255, 0.95)`,
  boxShadow: '0 0 10px rgba(0, 255, 255, 0.2)',
  opacity: 0,
  willChange: 'transform',
} as const

const cornerStyles = [
  {
    borderRight: 'none',
    borderBottom: 'none',
  },
  {
    borderLeft: 'none',
    borderBottom: 'none',
  },
  {
    borderLeft: 'none',
    borderTop: 'none',
  },
  {
    borderRight: 'none',
    borderTop: 'none',
  },
] as const

/**
 * Four corner brackets that follow the pointer and lock around the link or button under it. They are invisible
 * until a target is active, and Cursor draws the reticle itself.
 */
export default function TargetCursor() {
  const cursorRef = useRef<HTMLDivElement>(null)
  const [isMobile] = useState(isMobileDevice)

  useEffect(() => {
    const cursor = cursorRef.current
    if (isMobile || !cursor) return

    const root = document.documentElement
    const corners = Array.from(cursor.querySelectorAll<HTMLDivElement>('.target-cursor-corner'))
    const originalCursor = document.body.style.cursor
    /** 0 while idle, eased to 1 once a target is active. It scales how far each frame pulls the brackets. */
    const strength = { value: 0 }

    let activeTarget: Element | null = null
    let lastPointer: { x: number; y: number } | null = null
    let resumeTimeout: ReturnType<typeof setTimeout> | null = null
    let stopSpinTimeout: ReturnType<typeof setTimeout> | null = null

    document.body.style.cursor = 'none'

    gsap.set(cursor, {
      x: window.innerWidth / 2,
      y: window.innerHeight / 2,
    })

    // Reduced motion gets no spin timeline. The brackets still lock onto targets.
    let spinTl = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      ? null
      : gsap.timeline({ repeat: -1, paused: true }).to(cursor, {
          rotation: '+=360',
          duration: SPIN_DURATION,
          ease: 'none',
        })

    const pointerPosition = () => lastPointer ?? {
      x: gsap.getProperty(cursor, 'x') as number,
      y: gsap.getProperty(cursor, 'y') as number,
    }

    const scheduleSpinResume = () => {
      if (resumeTimeout) {
        clearTimeout(resumeTimeout)
      }
      if (stopSpinTimeout) clearTimeout(stopSpinTimeout)
      // Keep rotating through the fade-out, then sleep once all four brackets are transparent. The next hover
      // resets the rotation to zero.
      stopSpinTimeout = setTimeout(() => {
        spinTl?.pause()
        gsap.killTweensOf(cursor, 'rotation')
        stopSpinTimeout = null
      }, 200)

      resumeTimeout = setTimeout(() => {
        if (!activeTarget && spinTl) {
          const currentRotation = gsap.getProperty(cursor, 'rotation') as number
          const normalizedRotation = currentRotation % 360

          spinTl.kill()
          spinTl = gsap.timeline({ repeat: -1 }).to(cursor, {
            rotation: '+=360',
            duration: SPIN_DURATION,
            ease: 'none',
          })

          gsap.to(cursor, {
            rotation: normalizedRotation + 360,
            duration: SPIN_DURATION * (1 - normalizedRotation / 360),
            ease: 'none',
            onComplete: () => {
              spinTl?.restart()
            },
          })
        }

        resumeTimeout = null
      }, 50)
    }

    // Runs on GSAP's ticker while a target is active, so the brackets track a target that moves or resizes.
    const followTarget = () => {
      if (!activeTarget) return
      const pull = strength.value
      if (pull === 0) return

      const { x: cursorX, y: cursorY } = pointerPosition()
      const targetPositions = cornerPositionsAround(activeTarget)

      corners.forEach((corner, i) => {
        const currentX = gsap.getProperty(corner, 'x') as number
        const currentY = gsap.getProperty(corner, 'y') as number
        const targetX = targetPositions[i].x - cursorX
        const targetY = targetPositions[i].y - cursorY

        gsap.to(corner, {
          x: currentX + (targetX - currentX) * pull,
          y: currentY + (targetY - currentY) * pull,
          duration: pull >= 0.99 ? 0.2 : 0.05,
          ease: 'power1.out',
          overwrite: 'auto',
        })
      })
    }

    const deactivateTarget = (skipSpinResume = false) => {
      activeTarget = null
      gsap.ticker.remove(followTarget)
      gsap.set(strength, { value: 0, overwrite: true })

      corners.forEach((corner, index) => {
        gsap.killTweensOf(corner)
        gsap.to(corner, {
          x: REST_POSITIONS[index].x,
          y: REST_POSITIONS[index].y,
          opacity: 0,
          duration: 0.18,
          ease: 'power3.out',
          overwrite: 'auto',
        })
      })

      if (!skipSpinResume) {
        scheduleSpinResume()
      }
    }

    const activateTarget = (target: Element) => {
      if (activeTarget === target) return
      if (stopSpinTimeout) {
        clearTimeout(stopSpinTimeout)
        stopSpinTimeout = null
      }

      if (resumeTimeout) {
        clearTimeout(resumeTimeout)
        resumeTimeout = null
      }

      const isStartingHover = activeTarget === null
      activeTarget = target

      const { x: cursorX, y: cursorY } = pointerPosition()
      const targetPositions = cornerPositionsAround(target)

      if (isStartingHover) {
        corners.forEach(corner => gsap.killTweensOf(corner))
        gsap.killTweensOf(cursor, 'rotation')
        spinTl?.pause()
        gsap.set(cursor, { rotation: 0 })
        gsap.to(corners, { opacity: 1, duration: 0.12, overwrite: 'auto' })
        gsap.ticker.add(followTarget)
        gsap.to(strength, {
          value: 1,
          duration: HOVER_DURATION,
          ease: 'power2.out',
        })
      }

      corners.forEach((corner, i) => {
        gsap.to(corner, {
          x: targetPositions[i].x - cursorX,
          y: targetPositions[i].y - cursorY,
          duration: isStartingHover ? 0.2 : 0.12,
          ease: 'power2.out',
          overwrite: 'auto',
        })
      })
    }

    // A region marked data-target-cursor="off" opts every element inside it out of the brackets.
    const resolveTarget = (element: Element | null) => {
      if (!element || element.closest('[data-target-cursor="off"]')) return null
      return element.closest(TARGET_SELECTOR) ?? null
    }

    const isSketchbookActive = () => root.classList.contains('sketchbook-mode')

    const syncTarget = (candidate: Element | null) => {
      if (candidate) {
        activateTarget(candidate)
        return
      }

      if (activeTarget) {
        deactivateTarget()
      }
    }

    // Forget the pointer and let go of the target: the pointer left the page, or the sketchbook covers it.
    const releasePointer = () => {
      lastPointer = null
      if (activeTarget) {
        deactivateTarget()
      }
    }

    const moveHandler = (e: MouseEvent) => {
      if (isSketchbookActive()) {
        releasePointer()
        return
      }

      lastPointer = { x: e.clientX, y: e.clientY }
      gsap.set(cursor, { x: e.clientX, y: e.clientY })
      // The browser has already hit-tested a real move with no button down, and its target is the element under
      // the pointer. elementFromPoint returns the same element but forces a style and layout pass on every move.
      // A pressed button can capture the pointer and retarget the event, and a scripted event carries whatever
      // target it was dispatched on, so both take the hit test.
      const underPointer = e.isTrusted && e.buttons === 0 && e.target instanceof Element
        ? e.target
        : document.elementFromPoint(e.clientX, e.clientY)
      syncTarget(resolveTarget(underPointer))
    }

    // Scrolling moves elements under a pointer that stays still.
    const scrollHandler = () => {
      if (isSketchbookActive()) return
      syncTarget(lastPointer ? resolveTarget(document.elementFromPoint(lastPointer.x, lastPointer.y)) : null)
    }

    // Let go when the page's own state takes the target away: the sketchbook covers it, or it fades out as a role's
    // journey opens or closes (useRolesView).
    const syncPageState = () => {
      if (isSketchbookActive()) releasePointer()
      else if (activeTarget && (root.classList.contains('roles-departing') || root.classList.contains('roles-leaving'))) deactivateTarget()
    }

    const classObserver = new MutationObserver(syncPageState)
    classObserver.observe(root, { attributes: true, attributeFilter: ['class'] })
    syncPageState()

    const mouseDownHandler = () => {
      gsap.killTweensOf(cursor)
      gsap.killTweensOf(corners)

      gsap.to(cursor, { scale: 0.84, duration: 0.14, ease: 'power2.out', overwrite: 'auto' })
      gsap.fromTo(
        corners,
        { scale: 1 },
        { scale: 0.78, duration: 0.14, ease: 'power2.out', yoyo: true, repeat: 1, overwrite: 'auto' },
      )
    }

    const mouseUpHandler = () => {
      gsap.to(cursor, { scale: 1, duration: 0.24, ease: 'power3.out', overwrite: 'auto' })
    }

    window.addEventListener('mousemove', moveHandler)
    window.addEventListener('scroll', scrollHandler, { passive: true })
    window.addEventListener('mousedown', mouseDownHandler)
    window.addEventListener('mouseup', mouseUpHandler)
    window.addEventListener('blur', releasePointer)
    document.addEventListener('mouseleave', releasePointer)

    return () => {
      gsap.ticker.remove(followTarget)
      window.removeEventListener('mousemove', moveHandler)
      window.removeEventListener('scroll', scrollHandler)
      window.removeEventListener('mousedown', mouseDownHandler)
      window.removeEventListener('mouseup', mouseUpHandler)
      window.removeEventListener('blur', releasePointer)
      document.removeEventListener('mouseleave', releasePointer)
      classObserver.disconnect()
      if (resumeTimeout) {
        clearTimeout(resumeTimeout)
      }
      if (stopSpinTimeout) clearTimeout(stopSpinTimeout)
      if (activeTarget) {
        deactivateTarget(true)
      }
      spinTl?.kill()
      document.body.style.cursor = originalCursor
    }
  }, [isMobile])

  if (isMobile) return null

  return (
    <div ref={cursorRef} className="target-cursor" aria-hidden="true" style={wrapperStyle}>
      {cornerStyles.map((cornerStyle, index) => (
        <div
          key={index}
          className="target-cursor-corner"
          style={{ ...cornerBaseStyle, ...cornerStyle }}
        />
      ))}
    </div>
  )
}
