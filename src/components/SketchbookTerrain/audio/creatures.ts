// What the animals are doing, made audible. The frame loop copies each animal's state into the world signals, and
// this module compares it with what it saw a twentieth of a second ago: a new action, a foot coming down, wings
// opening. The calls the animals choose to make arrive through `signals.calls` and are voiced here as well.
import type { RefObject } from 'react'
import type { Camera } from 'three'
import type { Action } from '../animals/behaviour.ts'
import { signals, type HeardAnimal } from '../worldSignals.ts'
import { rand, type Engine } from './engine.ts'
import type { Foley } from './foley.ts'
import type { Voices } from './voices.ts'

/** Body sounds carry this far, in world units. */
const HEARING = 30
/** Footfalls carry less far than voices. */
const FOOTFALL_RANGE = 22
/** The most footfalls that start in one tick, so a herd in flight does not use every voice. */
const FOOTFALLS_PER_TICK = 4
/** The flock's calls reach the ground within this horizontal distance. */
const FLOCK_RANGE = 48
/** Loudness falls to half at this distance from an animal. */
const REACH = 9
const SLOTS = signals.animals.length

export type Creatures = ReturnType<typeof createCreatures>

export function createCreatures(engine: Engine, voices: Voices, foley: Foley, camera: RefObject<Camera | null>) {
  // What each animal was doing at the last tick. The arrays are allocated once and indexed like `signals.animals`.
  const lastAction: (Action | null)[] = new Array(SLOTS).fill(null)
  const beat = new Int32Array(SLOTS), aloft = new Uint8Array(SLOTS), winged = new Uint8Array(SLOTS)
  // Audio time of each animal's next habitual sound, and of its last footfall.
  const next = new Float64Array(SLOTS), stepped = new Float64Array(SLOTS)
  let known = 0, fleeing = 0, startledAt = -60, nextFlock = 0

  const spot = (a: HeardAnimal) => engine.place(camera.current, a.x, a.y, a.z, REACH)

  // Voice the calls reported since the last tick, at most four of them. Reports that waited through a pause are
  // dropped. An alarm close by raises the tension of the scene, and a loud call makes the lead rest.
  const drainCalls = (t: number, audible: boolean) => {
    const calls = signals.calls
    if (!calls.length) return
    const clock = performance.now() / 1000
    for (let i = 0, played = 0; i < calls.length && played < 4; i++) {
      const call = calls[i]
      if (clock - call.time > 1.5) continue
      const where = engine.place(camera.current, call.x, call.y, call.z, 12)
      if (where.gain < .08) continue
      if (call.mood === 'alarm' && where.gain > .2) engine.scene.tension = Math.min(1, engine.scene.tension + .4)
      if (!audible) continue
      const length = voices.call(t + played * .04, call.type, call.mood, where)
      if (where.gain > .25 && call.mood !== 'idle' && call.mood !== 'splash') {
        engine.busyUntil = Math.max(engine.busyUntil, t + Math.min(2.5, length))
      }
      played++
    }
    calls.length = 0
  }

  // Make the sound an action repeats for as long as it lasts, and return the seconds until the next one. `range`
  // is the distance to the listener, and the quietest habits are skipped beyond a few steps.
  const habit = (t: number, a: HeardAnimal, range: number) => {
    switch (a.action) {
      case 'drink':
        foley.lap(t, spot(a))
        return rand(1.1, 1.9)
      case 'soak':
        if (a.type === 'capybara') foley.grumble(t, spot(a))
        return rand(4, 8)
      case 'swim':
        foley.paddle(t, spot(a))
        return rand(.7, 1.2)
      case 'prowl':
      case 'chase':
        if (a.type === 'tasmanianDevil') foley.prowl(t, spot(a), a.action === 'chase')
        else if (a.type === 'scotty') foley.yip(t, spot(a))
        return a.action === 'chase' ? rand(1, 1.8) : rand(2.6, 4.6)
      case 'play':
        if (a.type !== 'scotty') return 1
        if (Math.random() < .5) foley.yip(t, spot(a))
        else foley.pant(t, spot(a))
        return rand(.9, 1.7)
      case 'heel':
      case 'approach':
      case 'sit':
      case 'greet':
        if (a.type === 'scotty' && range < 11) foley.pant(t, spot(a))
        return rand(2.4, 4)
      case 'graze':
        if (range < 13) foley.munch(t, spot(a))
        return rand(1.6, 3.2)
      case 'sniff':
        if (range < 11) foley.sniff(t, spot(a))
        return rand(1.4, 2.4)
      case 'peck':
        if (range < 9) foley.peck(t, spot(a))
        return rand(1, 2.2)
      case 'sleep':
        if (range < 7) foley.breath(t, spot(a))
        return rand(3.4, 4.4)
      case 'carried':
        foley.protest(t, a.type, spot(a), .55)
        return rand(2, 3.4)
      case 'soar':
        if (range < 16) foley.wingbeat(t, spot(a))
        return rand(.5, .9)
      default:
        return 1
    }
  }

  return {
    /** Forget what the animals were doing, after a pause in which nobody was listening. */
    forget() {
      known = 0
    },

    /**
     * Compare every animal with the last tick and make the sounds of what changed. With `audible` false it only
     * keeps track, so that the piece still hears a fright and nothing plays when the nature layer is off.
     */
    tick(t: number, audible: boolean) {
      drainCalls(t + .03, audible)
      const eye = camera.current?.position
      if (!eye) return
      const count = Math.min(signals.animalCount, SLOTS)
      let runners = 0, footfalls = 0
      for (let i = 0; i < count; i++) {
        const a = signals.animals[i], before = lastAction[i]
        if (a.action === 'flee') runners++
        const range = Math.hypot(a.x - eye.x, a.y - eye.y, a.z - eye.z)
        const stride = Math.floor(a.gait / Math.PI)
        // An animal seen for the first time has no past to compare with.
        if (audible && i < known && before !== null && range < HEARING) {
          // A new action announces itself.
          if (a.action !== before) {
            next[i] = t + rand(.3, 1)
            if (a.action === 'carried') {
              const length = foley.protest(t, a.type, spot(a), 1)
              engine.busyUntil = Math.max(engine.busyUntil, t + length)
              next[i] = t + rand(1.8, 3)
            } else if (before === 'carried') foley.setDown(t, spot(a))
            else if (a.action === 'shake') foley.shake(t, spot(a))
            else if (a.action === 'play' && a.type === 'scotty') foley.yip(t, spot(a))
            else if (a.action === 'chase' && a.type === 'tasmanianDevil') foley.prowl(t, spot(a), true)
          }
          // Wings open and close.
          if (a.flying !== (winged[i] === 1)) {
            if (a.flying) foley.takeoff(t, spot(a))
            else foley.landing(t, spot(a))
          }
          // Feet: one sound per half stride on the ground, and one per landing for an animal that hops or bounds.
          // A swimmer's feet are off the bed, and its strokes are a habit of the action.
          const afoot = !a.flying && a.action !== 'carried' && a.action !== 'swim' && a.action !== 'soak'
          if (afoot && range < FOOTFALL_RANGE && footfalls < FOOTFALLS_PER_TICK) {
            const landed = aloft[i] === 1 && !a.airborne
            const strode = !a.airborne && a.speed > .4 && stride !== beat[i]
            if ((landed || strode) && t - stepped[i] > .11) {
              stepped[i] = t
              footfalls++
              const weight = (landed ? 1.25 : .55 + .45 * Math.min(1, a.speed / 6)) * Math.min(1.3, a.scale)
              if (a.wet) foley.slosh(t, spot(a), weight)
              else foley.step(t, spot(a), a.type, weight)
            }
          }
          if (t >= next[i]) next[i] = t + habit(t, a, range)
        }
        lastAction[i] = a.action
        beat[i] = stride
        aloft[i] = a.airborne ? 1 : 0
        winged[i] = a.flying ? 1 : 0
      }
      known = count

      // A fright that spreads: when several animals bolt together, the birds around the listener take it up.
      if (runners > fleeing) engine.scene.tension = Math.max(engine.scene.tension, .55)
      if (runners >= fleeing + 2 && t - startledAt > 8) {
        startledAt = t
        engine.scene.tension = 1
        if (audible) {
          for (let i = 0; i < 3; i++) {
            const bearing = rand(0, Math.PI * 2), away = rand(7, 22)
            const where = engine.place(camera.current, eye.x + Math.cos(bearing) * away, eye.y + rand(2, 7),
              eye.z + Math.sin(bearing) * away, 14)
            voices.birdsong(t + .15 + i * rand(.18, .32), where, .1, 'alarm')
            if (i === 0) foley.takeoff(t + .1, where)
          }
        }
      }
      fleeing = runners

      // The flock calls as it passes over.
      const flock = signals.flock
      if (audible && flock.count > 0 && t >= nextFlock) {
        const away = Math.hypot(flock.x - eye.x, flock.z - eye.z)
        nextFlock = t + 1
        if (away < FLOCK_RANGE) {
          foley.flockCall(t, engine.place(camera.current, flock.x, flock.y, flock.z, 34))
          nextFlock = t + rand(1.6, 3.4) * (1 + away / 30)
        }
      }
    },
  }
}
