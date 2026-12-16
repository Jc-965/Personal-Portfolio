// The stick of a game of fetch: where it is, who has it, and how it flies when the visitor throws it.
//
// This is plain arithmetic with no rendering types, like behaviour.ts. Distances are world units and times are
// seconds on the simulation clock.

/** What the stick is doing: lying on the ground, in the visitor's hand, in the air, in a mouth, or on the water. */
export const STICK = { lying: 0, held: 1, flying: 2, carried: 3, afloat: 4 } as const
/** What `stepStick` reports on the frame the stick comes down. */
export const LANDED = { none: 0, ground: 1, water: 2 } as const

export interface Stick {
  state: number
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  /** The way it points on the ground plane, and how far it has tumbled end over end. */
  heading: number
  spin: number
  /** Index of the animal that carries it, or -1. */
  holder: number
  /** Where it was thrown from, and the bank that it drifts to when it lands on water. */
  fromX: number
  fromZ: number
  shoreX: number
  shoreZ: number
  /** True once a terrier has given the stick up as out of reach. The next one to look for it finds another. */
  lost: boolean
  /** When it last came to rest. */
  restAt: number
  /** Goes up by one with every throw. */
  throws: number
}

const GRAVITY = 16
/** How high above the ground the middle of a lying stick is. */
const REST = .07
/** Water deeper than this floats the stick. A terrier wades a little deeper. */
const FLOATS = .16
const DRIFT = 1.2

type Ground = (x: number, z: number) => number

export function createStick(x: number, y: number, z: number, heading: number): Stick {
  return {
    state: STICK.lying, x, y: y + REST, z, vx: 0, vy: 0, vz: 0, heading, spin: 0, holder: -1,
    fromX: x, fromZ: z, shoreX: x, shoreZ: z, lost: false, restAt: 0, throws: 0,
  }
}

/** Throw the stick from a point along a unit direction. It leaves a little above the line of sight. */
export function throwStick(stick: Stick, x: number, y: number, z: number, dx: number, dy: number, dz: number) {
  stick.state = STICK.flying
  stick.holder = -1
  stick.lost = false
  stick.fromX = x
  stick.fromZ = z
  stick.x = x + dx * .7
  stick.y = y - .35 + dy * .7
  stick.z = z + dz * .7
  stick.vx = dx * 14.5
  stick.vy = dy * 14.5 + 4.2
  stick.vz = dz * 14.5
  stick.heading = Math.atan2(-dz, dx)
  stick.throws++
}

/** Lay the stick on the ground at a point. */
export function restStick(stick: Stick, x: number, z: number, now: number, ground: Ground, waterLevel: number) {
  stick.state = STICK.lying
  stick.holder = -1
  stick.lost = false
  stick.x = x
  stick.z = z
  stick.y = Math.max(ground(x, z), waterLevel) + REST
  stick.vx = stick.vy = stick.vz = 0
  stick.spin = 0
  stick.restAt = now
}

/**
 * Find the bank that a floating stick drifts to and leave it in shoreX and shoreZ. The stick comes back the way
 * it was thrown, so it lands on the thrower's side of the water. When that line never leaves the water, it makes
 * for the nearest dry ground instead.
 */
function findShore(stick: Stick, ground: Ground, waterLevel: number, limit: number) {
  const dx = stick.fromX - stick.x, dz = stick.fromZ - stick.z
  const back = Math.sqrt(dx * dx + dz * dz)
  for (let r = 1; r <= back; r += 1) {
    const x = stick.x + dx / back * r, z = stick.z + dz / back * r
    if (ground(x, z) > waterLevel) {
      stick.shoreX = x
      stick.shoreZ = z
      return
    }
  }
  for (let r = 1.5; r <= 60; r += 1.5) {
    for (let ray = 0; ray < 12; ray++) {
      const angle = ray * Math.PI / 6 + r
      const x = stick.x + Math.cos(angle) * r, z = stick.z + Math.sin(angle) * r
      if (Math.abs(x) > limit || Math.abs(z) > limit) continue
      if (ground(x, z) > waterLevel) {
        stick.shoreX = x
        stick.shoreZ = z
        return
      }
    }
  }
}

/**
 * Advance the stick by one frame. In the air it falls, on water it drifts to the nearest bank, and on the ground
 * it follows the land as the visitor sculpts. Returns one of LANDED on the frame it comes down.
 */
export function stepStick(stick: Stick, dt: number, now: number, ground: Ground, waterLevel: number, limit: number) {
  if (stick.state === STICK.flying) {
    stick.vy -= GRAVITY * dt
    stick.x += stick.vx * dt
    stick.y += stick.vy * dt
    stick.z += stick.vz * dt
    stick.spin += dt * 13
    // The stick stops dead at the edge of the valley and drops from there.
    if (Math.abs(stick.x) > limit || Math.abs(stick.z) > limit) {
      stick.x = Math.min(limit, Math.max(-limit, stick.x))
      stick.z = Math.min(limit, Math.max(-limit, stick.z))
      stick.vx = stick.vz = 0
    }
    const floor = ground(stick.x, stick.z)
    if (stick.y > Math.max(floor, waterLevel) + REST || stick.vy > 0) return LANDED.none
    stick.vx = stick.vy = stick.vz = 0
    stick.spin = 0
    stick.restAt = now
    if (waterLevel - floor > FLOATS) {
      stick.state = STICK.afloat
      stick.y = waterLevel + .02
      findShore(stick, ground, waterLevel, limit)
      return LANDED.water
    }
    stick.state = STICK.lying
    stick.y = Math.max(floor, waterLevel) + REST
    return LANDED.ground
  }
  if (stick.state === STICK.afloat) {
    const dx = stick.shoreX - stick.x, dz = stick.shoreZ - stick.z
    const d = Math.sqrt(dx * dx + dz * dz)
    if (d > .05) {
      stick.x += dx / d * Math.min(d, DRIFT * dt)
      stick.z += dz / d * Math.min(d, DRIFT * dt)
      stick.heading += dt * .4
    }
    // It grounds where the water is shallow enough for a terrier to wade to it.
    if (waterLevel - ground(stick.x, stick.z) <= FLOATS || d <= .05) {
      stick.state = STICK.lying
      stick.restAt = now
    }
    return LANDED.none
  }
  if (stick.state === STICK.lying) stick.y = Math.max(ground(stick.x, stick.z), waterLevel) + REST
  return LANDED.none
}
