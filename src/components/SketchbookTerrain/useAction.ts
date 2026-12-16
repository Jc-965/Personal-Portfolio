// The "use" action of Explore: what the prompt shows, and the helpers that the landmarks, the water, and the canoe
// share when they offer something to use.
//
// UseWatcher in FieldPlay.tsx asks interact.ts for the nearest usable thing a few times a second and stores it
// here. UsePrompt in the interface subscribes, so the prompt renders only when the thing or its label changes.
import type { Interaction, View } from './interact.ts'

/** The key that uses the thing in the prompt, as controls.ts names keys. */
export const USE_KEY = 'e'
/** A press of the use key or button counts for this long, in milliseconds. */
export const USE_BUFFER_MS = 400

export interface Prompt {
  id: string
  label: string
}

let current: Prompt | null = null
const listeners = new Set<() => void>()

export const prompt = {
  get: () => current,
  subscribe(listener: () => void) {
    listeners.add(listener)
    return () => { listeners.delete(listener) }
  },
  /** Show the label of an interaction, or hide the prompt with null. Nothing happens while it stays the same. */
  show(found: Interaction | null) {
    if (found ? current?.id === found.id && current.label === found.label : !current) return
    current = found ? { id: found.id, label: found.label } : null
    listeners.forEach(listener => listener())
  },
}

/** Cosine of the widest angle between the line of sight and a thing that still counts as looking at it. */
const GAZE = .965

/** Whether the visitor looks straight at a point, within about fifteen degrees. */
export function lookingAt(view: View, x: number, y: number, z: number) {
  const dx = x - view.position.x, dy = y - view.position.y, dz = z - view.position.z
  const far = Math.hypot(dx, dy, dz)
  return far > 1e-3 && (dx * view.direction.x + dy * view.direction.y + dz * view.direction.z) / far > GAZE
}

/**
 * How near a usable thing is to the visitor, for ranking against the other things in reach. `y` is the height
 * of the middle of the thing. The result is the distance across the ground plus up to about two units for a
 * thing that is off to the side, so of two things side by side the one the visitor faces wins. A thing they
 * look straight at ranks four times nearer, which picks the far one of two things in a line, such as the fire
 * behind the log seat. Returns Infinity for a thing farther than `range`, behind the visitor, or on ground well
 * above or below them.
 */
export function nearness(view: View, x: number, y: number, z: number, range: number) {
  const dx = x - view.position.x, dz = z - view.position.z
  const flat = Math.hypot(dx, dz)
  // A standing eye is about two units above the middle of a thing on the same ground.
  const below = view.position.y - y
  if (flat > range || below < -2.5 || below > 6) return Infinity
  if (lookingAt(view, x, y, z)) return flat * .25
  // Standing on the thing itself, the way the visitor faces does not matter.
  if (flat < .35) return flat
  const facing = (dx * view.direction.x + dz * view.direction.z) / flat
  return facing < -.15 ? Infinity : flat + (1 - facing) * 2
}

let painter: (() => boolean) | null = null

/** Register what painting at the easel does. The interface registers its photo capture. Returns a way to remove it. */
export function onPaint(listener: () => boolean) {
  painter = listener
  return () => { if (painter === listener) painter = null }
}

/** Paint the view from the easel. Returns whether a picture was started. */
export const paint = () => painter?.() ?? false
