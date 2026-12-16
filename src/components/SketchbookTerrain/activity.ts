// What the visitor is doing in Explore besides walking: sitting on a seat, or paddling the canoe.
//
// A landmark or the canoe starts an activity when the visitor uses it. The camera controller reads this state
// every frame, places the eye for it, and ends it when the visitor asks to leave.

export interface Seat {
  x: number
  z: number
  /** Height of the seated eye above the ground under the seat. */
  eye: number
  /** The way the seat faces in radians, measured like the walker's yaw. */
  yaw: number
  /** The tilt of the view that the eye settles to, in radians. */
  pitch: number
}

export const activity = {
  kind: 'walk' as 'walk' | 'sit' | 'canoe',
  /** The seat in use while `kind` is 'sit'. */
  seat: { x: 0, z: 0, eye: 1.5, yaw: 0, pitch: 0 } as Seat,
  /** Index in the `boats` of boats.ts of the boat in use while `kind` is 'canoe'. */
  boat: 0,
  /** Set to ask the camera controller to stand the visitor up, or to put them ashore, on its next frame. */
  leaving: false,
}

/** Sit the visitor down. The camera settles into the seat, and the walker stays where they stood. */
export function sit(x: number, z: number, eye: number, yaw: number, pitch = -.06) {
  activity.seat.x = x
  activity.seat.z = z
  activity.seat.eye = eye
  activity.seat.yaw = yaw
  activity.seat.pitch = pitch
  activity.kind = 'sit'
  activity.leaving = false
}

/** Put the visitor in a boat. */
export function board(boat: number) {
  activity.boat = boat
  activity.kind = 'canoe'
  activity.leaving = false
}

/** Ask to stand up or to step out of the boat. */
export function leave() {
  if (activity.kind !== 'walk') activity.leaving = true
}

/** Back to walking at once, with no move to make. A change of world, of mode, or of perch calls it. */
export function resetActivity() {
  activity.kind = 'walk'
  activity.leaving = false
}
