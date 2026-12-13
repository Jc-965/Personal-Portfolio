/** The pointer's input to a stage's pose: its eased position over the stage and a drag. */

export interface Interaction {
  /** Radians added to the centrepiece's yaw by a drag. */
  dragYaw: number
  /** Pointer position over the stage, -1 to 1 on each axis, eased. 0 when the pointer is away or coarse. */
  tiltX: number
  tiltY: number
}

/** Largest drag yaw, radians (about 40 degrees). */
export const MAX_DRAG = 0.7
/** Radians of drag yaw per CSS px of horizontal drag. */
const DRAG_RATE = 0.006
/**
 * Time constants of the project stages' pointer easing, seconds. The tilt follows the pointer with a soft ease
 * instead of snapping to it, and a drag follows more closely.
 */
const EASE = { dragYaw: 0.2, tiltX: 0.32, tiltY: 0.32 } as const
/** An interaction this close to its goal, in its own units, lands on it and stops the loop. */
const EASE_REST = 1e-3
/** CSS px at the window's right edge left to the scroll rail, where a press starts no drag. */
const RAIL_GUTTER = 32

/** The drag yaw of a drag that started at `start` radians and has moved `dx` CSS px, within MAX_DRAG. */
export const dragYawAt = (start: number, dx: number) => Math.max(-MAX_DRAG, Math.min(MAX_DRAG, start + dx * DRAG_RATE))

/** Eases each part of `interaction` toward `goal` with its own time constant. Returns true while any part still moves. */
export function settle(interaction: Interaction, goal: Interaction, dt: number): boolean {
  let moving = false
  for (const key of ['dragYaw', 'tiltX', 'tiltY'] as const) {
    const delta = goal[key] - interaction[key]
    if (Math.abs(delta) > EASE_REST) {
      interaction[key] += delta * (1 - Math.exp(-dt / EASE[key]))
      moving = true
    } else interaction[key] = goal[key]
  }
  return moving
}

/**
 * Pointer input on a project stage's canvas, written into `goal` for settle. A primary press drags the centrepiece's
 * yaw, which springs back on release, unless it lands on a link, a button, or the scroll rail's gutter, or `press`
 * takes it (with the press point in the stage's normalised device coordinates). A fine pointer tilts the centrepiece
 * by its place in the viewport, and with `pointer` its place over the stage is tracked too. `wake` restarts the draw
 * loop. Returns the call that removes the listeners.
 */
export function listenPointer(
  stage: HTMLElement,
  goal: Interaction,
  wake: () => void,
  pointer?: { x: number; y: number; inside: boolean },
  press?: (ndc: { x: number; y: number }) => boolean | undefined,
): () => void {
  let drag: { id: number; x: number; start: number } | null = null
  const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)')
  const toNdc = (event: PointerEvent) => {
    const rect = stage.getBoundingClientRect()
    return { x: ((event.clientX - rect.left) / rect.width) * 2 - 1, y: -(((event.clientY - rect.top) / rect.height) * 2 - 1) }
  }
  const onDown = (event: PointerEvent) => {
    if (event.button !== 0 || event.clientX > window.innerWidth - RAIL_GUTTER) return
    if ((event.target as Element | null)?.closest('a, button')) return
    if (press?.(toNdc(event))) { wake(); return }
    drag = { id: event.pointerId, x: event.clientX, start: goal.dragYaw }
    stage.setPointerCapture?.(event.pointerId)
  }
  const onMove = (event: PointerEvent) => {
    if (drag && event.pointerId === drag.id) {
      goal.dragYaw = dragYawAt(drag.start, event.clientX - drag.x)
      wake()
    }
    if (finePointer.matches) {
      goal.tiltX = (event.clientX / window.innerWidth - 0.5) * 2
      goal.tiltY = (event.clientY / window.innerHeight - 0.5) * 2
      if (pointer) {
        const ndc = toNdc(event)
        pointer.x = ndc.x
        pointer.y = ndc.y
        pointer.inside = true
      }
      wake()
    }
  }
  const onRelease = (event: PointerEvent) => {
    if (!drag || event.pointerId !== drag.id) return
    drag = null
    goal.dragYaw = 0
    wake()
  }
  const onLeave = () => {
    goal.tiltX = 0
    goal.tiltY = 0
    if (pointer) pointer.inside = false
    wake()
  }
  stage.addEventListener('pointerdown', onDown)
  stage.addEventListener('pointerleave', onLeave)
  stage.addEventListener('pointermove', onMove, { passive: true })
  stage.addEventListener('pointerup', onRelease)
  stage.addEventListener('pointercancel', onRelease)
  return () => {
    stage.removeEventListener('pointerdown', onDown)
    stage.removeEventListener('pointerleave', onLeave)
    stage.removeEventListener('pointermove', onMove)
    stage.removeEventListener('pointerup', onRelease)
    stage.removeEventListener('pointercancel', onRelease)
  }
}
