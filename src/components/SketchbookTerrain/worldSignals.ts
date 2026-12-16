// Live state that the scene, the animals, and the soundscape share without re-rendering React.
//
// The frame loop writes these fields and the other systems read them on their own clocks. Everything here is plain
// mutable data. Times are seconds from performance.now() / 1000.
import type { AnimalType } from './animals/animalDefinitions.ts'
import type { Action } from './animals/behaviour.ts'

/** What is under the walker's feet, or under the camera's focus in sculpt mode. */
export type Surface = 'grass' | 'forest' | 'rock' | 'snow' | 'sand' | 'water'

/** Why an animal made a sound. */
export type CallMood = 'idle' | 'song' | 'alarm' | 'greet' | 'splash'

export interface AnimalCall {
  type: AnimalType
  mood: CallMood
  x: number
  y: number
  z: number
  time: number
}

/** What the soundscape hears of one animal: what it is doing, where, and how its body is moving. */
export interface HeardAnimal {
  type: AnimalType
  action: Action
  x: number
  y: number
  z: number
  /** Ground speed in world units per second. */
  speed: number
  scale: number
  /** Phase of the gait in radians. It advances by a full turn with every stride. */
  gait: number
  /** Off the ground in a hop or a bound. */
  airborne: boolean
  /** Standing or floating in water. */
  wet: boolean
  flying: boolean
}

/** The most animals the soundscape follows. A world holds fewer. */
const HEARD_SLOTS = 64

export const signals = {
  mode: 'sculpt' as 'sculpt' | 'explore' | 'ridge',
  /** Horizontal speed of the walker in explore mode, in world units per second. */
  walkSpeed: 0,
  /** Goes up by one on every footfall of the walker. */
  footfalls: 0,
  /** True while the walker is off the ground in a jump. Goes up with `landings` when they touch down. */
  airborne: false,
  landings: 0,
  surface: 'grass' as Surface,
  /** How enclosed by trees the listener is, 0 in the open to 1 in deep forest. */
  shelter: 0,
  /** The brush in world coordinates. `active` is true only while a stroke is changing the ground. */
  brush: { x: 0, z: 0, radius: 0, active: false, mode: 'raise' as string },
  /** Wind direction on the ground plane as a unit vector, its steady strength 0 to 1, and the current gust 0 to 1. */
  wind: { x: .8, z: .6, strength: .35, gust: 0 },
  /** The campfire's world position, or null in a world without one. It burns all day and glows at dusk. */
  fire: null as { x: number; y: number; z: number } | null,
  /** When the visitor last whistled. Zero until the first whistle. */
  whistleAt: 0,
  /** Recent animal sounds, oldest first. The soundscape drains the list. */
  calls: [] as AnimalCall[],
  /** True while the soundscape is running. The frame loop fills `animals` and `flock` only then. */
  listening: false,
  /** One slot per animal in the order of the animals group, valid up to `animalCount`. The slots are reused. */
  animals: Array.from({ length: HEARD_SLOTS }, (): HeardAnimal => ({
    type: 'deer', action: 'rest', x: 0, y: 0, z: 0, speed: 0, scale: 1, gait: 0,
    airborne: false, wet: false, flying: false,
  })),
  animalCount: 0,
  /** Centre of the flock that circles overhead, and how many birds are in it. Zero birds means no flock. */
  flock: { x: 0, y: 0, z: 0, count: 0 },
  /** When the visitor last took a photo. Zero until the first one. */
  shutterAt: 0,
}

const now = () => performance.now() / 1000

/** Report that an animal made a sound at a world position. The list keeps only the most recent calls. */
export function emitCall(type: AnimalType, mood: CallMood, x: number, y: number, z: number) {
  signals.calls.push({ type, mood, x, y, z, time: now() })
  if (signals.calls.length > 24) signals.calls.shift()
}

export function whistle() {
  signals.whistleAt = now()
}

export function shutter() {
  signals.shutterAt = now()
}

/** Copy one animal's state into its slot. The frame loop calls this for every animal while the sound is on. */
export function hearAnimal(index: number, animal: HeardAnimal) {
  const slot = signals.animals[index]
  if (!slot) return
  slot.type = animal.type
  slot.action = animal.action
  slot.x = animal.x
  slot.y = animal.y
  slot.z = animal.z
  slot.speed = animal.speed
  slot.scale = animal.scale
  slot.gait = animal.gait
  slot.airborne = animal.airborne
  slot.wet = animal.wet
  slot.flying = animal.flying
}
