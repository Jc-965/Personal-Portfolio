// What the animals are doing, made audible. The frame loop copies each animal's state into the world signals, and
// this module compares it with what it saw a twentieth of a second ago: a new action, a foot coming down, wings
// opening. The calls the animals choose to make arrive through `signals.calls` and are voiced here as well.
//
// voices.ts and foley.ts hold the voices of six species. The others have their voices here, built from the same
// primitives, and borrow the footfalls and splashes of the species whose body is most like theirs.
import type { RefObject } from 'react'
import type { Camera } from 'three'
import type { AnimalType, Creature } from '../animals/animalDefinitions.ts'
import type { Action } from '../animals/behaviour.ts'
import { signals, type CallMood, type HeardAnimal } from '../worldSignals.ts'
import { rand, type Engine, type Placement } from './engine.ts'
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

/** The species in voices.ts and foley.ts that each one sounds like on its feet, in the water, and in the hand. */
const KIN: Record<Creature, AnimalType> = {
  deer: 'deer', capybara: 'capybara', rabbit: 'rabbit', tasmanianDevil: 'tasmanianDevil', scotty: 'scotty', bird: 'bird',
  fox: 'scotty', squirrel: 'rabbit', goat: 'deer', penguin: 'capybara', tortoise: 'capybara', heron: 'bird',
}

/** One note of a song, as voices.ts sings it: the gap before it, its length, its glide in hertz, and its level. */
type Note = [gap: number, length: number, from: number, to: number, level: number]
type Voice = (t: number, where: Placement, mood: CallMood) => number

export type Creatures = ReturnType<typeof createCreatures>

export function createCreatures(engine: Engine, voices: Voices, foley: Foley, camera: RefObject<Camera | null>) {
  const { sing, growl, puff } = voices

  // The voices of the species that voices.ts does not know. A call returns how long it lasts, in seconds.
  const newVoices: Partial<Record<Creature, Voice>> = {
    fox(t, where, mood) {
      if (mood === 'alarm') {
        // A hoarse scream that falls away.
        growl(t, where, .26, 920, 610, .5, 1900, 31)
        puff(t, where, .08, 'white', 'bandpass', 2600, 1.2, .03, .4)
        return .5
      }
      if (mood === 'greet') {
        // A soft chatter of three quick notes.
        for (let i = 0; i < 3; i++) growl(t + i * .11, where, .14, 560 + i * 30, 500, .06, 1500)
        return .32
      }
      // A single dry bark.
      growl(t, where, .2, 640, 470, .11, 1500)
      return .11
    },
    squirrel(t, where, mood) {
      if (mood === 'alarm') {
        // A fast scolding chatter that ends in a buzz.
        const count = Math.floor(rand(6, 10))
        const notes = Array.from({ length: count }, (_, i): Note => [.04, .035, 2700 - i * 70, 2100 - i * 60, 1 - i * .04])
        const length = sing(t, where, .12, notes, true)
        growl(t + length, where, .1, 1500, 1100, .22, 2600, 55)
        return length + .22
      }
      const count = mood === 'greet' ? 2 : Math.floor(rand(2, 4))
      const pitch = mood === 'greet' ? rand(1150, 1350) : rand(1800, 2200)
      return sing(t, where, .09, Array.from({ length: count }, (): Note => [.09, .04, pitch * 1.15, pitch * .85, .9]), true)
    },
    goat(t, where, mood) {
      if (mood === 'alarm') {
        // A snort and a short, sharp bleat.
        puff(t, where, .32, 'pink', 'bandpass', 1300, 1.2, .006, .16)
        growl(t + .02, where, .26, 520, 420, .2, 1400, 13)
        return .24
      }
      if (mood === 'greet') {
        for (let i = 0; i < 2; i++) growl(t + i * .3, where, .18, 400 + i * 40, 460 + i * 40, .2, 1250, 12)
        return .5
      }
      // A long bleat with a waver in it.
      growl(t, where, .2, 390, 330, rand(.4, .6), 1100, 11)
      return .5
    },
    penguin(t, where, mood) {
      // A penguin brays like a small trumpet. An alarm is two harsh notes, and a greeting climbs.
      const notes = mood === 'alarm' ? 2 : mood === 'greet' ? 3 : 1
      for (let i = 0; i < notes; i++) {
        const pitch = mood === 'greet' ? 400 + i * 50 : mood === 'alarm' ? 520 : rand(380, 440)
        growl(t + i * .21, where, mood === 'alarm' ? .26 : .19, pitch, pitch * 1.18, .16, 1350, mood === 'alarm' ? 44 : 30)
      }
      return notes * .21
    },
    tortoise(t, where, mood) {
      if (mood === 'alarm') {
        // Air let out as the head goes in.
        puff(t, where, .13, 'white', 'highpass', 2800, .5, .04, .5, 1900)
        return .5
      }
      if (mood === 'greet') {
        growl(t, where, .1, 120, 96, .25, 400)
        return .25
      }
      return 0
    },
    heron(t, where, mood) {
      // A harsh croak, longest when the bird is put up from the water.
      const length = mood === 'alarm' ? .55 : mood === 'greet' ? .22 : .3
      growl(t, where, mood === 'alarm' ? .28 : .16, 265, 185, length, 900, 46)
      if (mood === 'greet') growl(t + .3, where, .14, 250, 190, .2, 900, 46)
      return mood === 'greet' ? .5 : length
    },
  }

  // What the same species say when the visitor picks them up.
  const protests: Partial<Record<Creature, (t: number, where: Placement, level: number) => number>> = {
    fox(t, where, level) {
      growl(t, where, .2 * level, 700, 1000, .3, 1900, 24)
      return .3
    },
    squirrel: (t, where, level) => sing(t, where, .1 * level, [[0, .1, 3000, 3700, 1], [.02, .12, 3700, 2600, .8]], true),
    goat(t, where, level) {
      growl(t, where, .22 * level, 480, 400, .4, 1300, 14)
      return .4
    },
    penguin(t, where, level) {
      growl(t, where, .2 * level, 560, 700, .22, 1500, 40)
      return .22
    },
    tortoise(t, where, level) {
      puff(t, where, .1 * level, 'white', 'highpass', 2800, .5, .04, .4, 1900)
      return .4
    },
    heron(t, where, level) {
      growl(t, where, .24 * level, 300, 200, .4, 950, 46)
      return .4
    },
  }
  const protest = (t: number, type: Creature, where: Placement, level: number) =>
    protests[type]?.(t, where, level) ?? foley.protest(t, KIN[type], where, level)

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
      // A splash has no voice in it, so every species borrows one from its kin.
      const own = call.mood === 'splash' ? undefined : newVoices[call.type]
      const length = own ? own(t + played * .04, where, call.mood) : voices.call(t + played * .04, KIN[call.type], call.mood, where)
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
      case 'petted':
        if (a.type === 'scotty' && range < 11) foley.pant(t, spot(a))
        return rand(2.4, 4)
      case 'fetch':
      case 'lead':
        // A terrier at a game pants as it runs and yips now and then.
        if (Math.random() < .3) foley.yip(t, spot(a))
        else if (range < 14) foley.pant(t, spot(a))
        return rand(1.3, 2.4)
      case 'inspect':
        if (range < 11) foley.sniff(t, spot(a))
        return rand(1.4, 2.4)
      case 'wade':
        // Water running off a heron's legs as it shifts its feet.
        if (range < 14) foley.slosh(t, spot(a), .45)
        return rand(3.5, 7)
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
        protest(t, a.type, spot(a), .55)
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
              const length = protest(t, a.type, spot(a), 1)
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
              else foley.step(t, spot(a), KIN[a.type], weight)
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
