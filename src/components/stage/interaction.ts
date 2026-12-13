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
