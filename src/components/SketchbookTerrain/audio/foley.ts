// The sounds of bodies in motion: feet, wings, mouths, and wet fur, plus the camera shutter, the cue for a change
// of view, and the things a visitor uses. Each is a short placed one-shot built from the primitives in voices.ts
// and one of its own.
import type { AnimalType } from '../animals/animalDefinitions.ts'
import { rand, type Engine, type NoiseColour, type Placement } from './engine.ts'
import type { Voices } from './voices.ts'

export type Foley = ReturnType<typeof createFoley>

export function createFoley(engine: Engine, voices: Voices) {
  const { ctx } = engine
  const { sing, growl, puff, thump, splash } = voices

  /**
   * Several pulses of filtered noise cut from one source, so a flurry of wing beats or a bout of panting costs one
   * voice. `every` is the time between pulses, and `fall` is how much quieter the last pulse is than the first.
   */
  const pulses = (t: number, where: Placement, level: number, colour: NoiseColour, type: BiquadFilterType,
    frequency: number, q: number, count: number, every: number, length: number, fall = 0) => {
    if (!engine.claim()) return 0
    const total = (count - 1) * every * 1.1 + length + .02
    const source = engine.burst(t, total, colour), filter = ctx.createBiquadFilter(), amp = ctx.createGain()
    const out = engine.spot(where, level)
    filter.type = type
    filter.frequency.value = frequency
    filter.Q.value = q
    amp.gain.setValueAtTime(0, t)
    for (let i = 0, at = t; i < count; i++, at += every * rand(.9, 1.1)) {
      amp.gain.setValueAtTime(0, at)
      amp.gain.linearRampToValueAtTime(1 - fall * i / count, at + length * .3)
      amp.gain.linearRampToValueAtTime(0, at + length)
    }
    source.connect(filter).connect(amp).connect(out.input)
    engine.release(source, filter, amp, ...out.nodes)
    return total
  }

  // What each species says when the visitor picks it up. A call returns its length in seconds.
  const protests: Record<AnimalType, (t: number, where: Placement, level: number) => number> = {
    // A wavering bleat.
    deer(t, where, level) {
      growl(t, where, .2 * level, 520, 430, .34, 1300, 9)
      return .34
    },
    // A thin squeal that rises and breaks.
    rabbit: (t, where, level) =>
      sing(t, where, .1 * level, [[0, .12, 2200, 2700, 1], [.01, .16, 2700, 1900, .8]], true),
    // Two indignant whistles.
    capybara: (t, where, level) =>
      sing(t, where, .12 * level, [[0, .1, 1500, 2000, 1], [.05, .14, 1700, 2300, .9]], true),
    // A whine that climbs.
    scotty(t, where, level) {
      growl(t, where, .17 * level, 600, 840, .36, 1700)
      return .36
    },
    // A short hoarse screech.
    tasmanianDevil(t, where, level) {
      growl(t, where, .24 * level, 190, 140, .32, 1200, 44)
      return .32
    },
    // Frantic chips.
    bird: (t, where, level) => sing(t, where, .11 * level,
      Array.from({ length: 5 }, (): [number, number, number, number, number] => [.05, .03, 5200, 3600, 1]), true),
  }

  return {
    pulses,

    /** One footfall of an animal on dry ground. Hooves thud, soft feet pat, and a small body barely ticks. */
    step(t: number, where: Placement, type: AnimalType, weight: number) {
      if (type === 'deer') thump(t, where, .16 * weight, 135, 78, .07)
      else if (type === 'capybara') thump(t, where, .1 * weight, 110, 70, .06)
      else if (type === 'rabbit') thump(t, where, .09 * weight, 190, 110, .045)
      else {
        puff(t, where, .05 * weight, 'pink', 'bandpass', type === 'bird' ? 2600 : 1100, 1, .002, .03, undefined, false)
      }
    },

    /** A foot coming down in shallow water. */
    slosh(t: number, where: Placement, weight: number) {
      puff(t, where, .07 * weight, 'white', 'lowpass', 2600, .6, .01, .14, 700, false)
    },

    /** Wings on takeoff: a quick flurry that thins out as the bird gets under way. */
    takeoff: (t: number, where: Placement) => pulses(t, where, .17, 'pink', 'lowpass', 950, .5, 6, .085, .07, .6),
    /** Wings on landing: a few slower back-strokes. */
    landing: (t: number, where: Placement) => pulses(t, where, .11, 'pink', 'lowpass', 800, .5, 3, .12, .085, .3),
    /** One wing beat of a bird that passes close. */
    wingbeat: (t: number, where: Placement) => pulses(t, where, .07, 'pink', 'lowpass', 850, .5, 2, .13, .08),

    /** A dog's open-mouthed panting. */
    pant: (t: number, where: Placement) => pulses(t, where, .075, 'white', 'bandpass', 1700, 1, 6, .15, .1, .25),
    /** A wet animal shaking itself dry. */
    shake: (t: number, where: Placement) => pulses(t, where, .15, 'white', 'highpass', 1700, .5, 9, .062, .05, .6),
    /** Teeth tearing grass. */
    munch: (t: number, where: Placement) => pulses(t, where, .05, 'white', 'bandpass', 2000, 1.2, 3, .17, .07),
    /** A nose working at the ground. */
    sniff: (t: number, where: Placement) => pulses(t, where, .045, 'white', 'highpass', 2600, .5, 3, .11, .06),
    /** A beak on the ground. */
    peck: (t: number, where: Placement) => pulses(t, where, .04, 'white', 'bandpass', 3200, 2, 3, .14, .02),

    /** A few laps of a tongue at the water. */
    lap(t: number, where: Placement) {
      const count = Math.floor(rand(3, 5))
      return sing(t, where, .05, Array.from({ length: count }, (): [number, number, number, number, number] => {
        const f = rand(360, 460)
        return [.14, .045, f, f * 1.6, 1]
      }))
    },

    /** The ripple of a swimmer's stroke. */
    paddle(t: number, where: Placement) {
      puff(t, where, .05, 'white', 'lowpass', 1500, .6, .05, .24, 600, false)
    },

    /** The slow breath of a sleeping animal. */
    breath(t: number, where: Placement) {
      puff(t, where, .03, 'pink', 'lowpass', 520, .5, .5, 1.1, 380, false)
    },

    /** A capybara's low, contented rumble in the water. */
    grumble(t: number, where: Placement) {
      growl(t, where, .11, 74, 62, .9, 330, 18)
    },

    /** The devil's growl as it hunts, and the snarl of a chase. */
    prowl(t: number, where: Placement, chasing: boolean) {
      if (chasing) growl(t, where, .2, 135, 100, .45, 950, 38)
      else growl(t, where, .15, 82, 66, .8, 410, 24)
    },

    /** Two quick, high barks of a dog at play. */
    yip(t: number, where: Placement) {
      growl(t, where, .16, 520, 710, .08, 1600)
      growl(t + rand(.12, .17), where, .14, 560, 760, .08, 1600)
    },

    /** The complaint of an animal that is picked up. `level` is 1 for the first cry and less for the ones after. */
    protest: (t: number, type: AnimalType, where: Placement, level: number) =>
      (protests[type] ?? protests.bird)(t, where, level),

    /** A soft thud as an animal is set back on its feet. */
    setDown(t: number, where: Placement) {
      thump(t, where, .14, 120, 70, .08)
    },

    /** The thin contact calls of the flock overhead. */
    flockCall(t: number, where: Placement) {
      for (let i = 0; i < 2; i++) {
        const p = rand(3200, 4300)
        sing(t + i * rand(.08, .3), where, .1, [[0, .05, p, p * 1.12, 1], [rand(.06, .12), .05, p * 1.05, p * .92, .8]])
      }
    },

    /** A tree leaning in a gust: a slow wooden squeak. */
    creak(t: number, where: Placement) {
      const pitch = rand(170, 240)
      growl(t, where, .06, pitch, pitch * rand(1.12, 1.3), rand(.35, .6), pitch * 3.6)
    },

    /** The camera: the mirror going up and the curtain closing. */
    shutter(t: number, where: Placement) {
      puff(t, where, .2, 'white', 'highpass', 2200, .5, .001, .014)
      thump(t, where, .16, 320, 190, .03)
      puff(t + .07, where, .12, 'white', 'bandpass', 1500, 1.4, .001, .02)
    },

    /** A soft rush of air as the view rises into the sky or sinks to the ground. */
    whoosh(t: number, where: Placement, rising: boolean) {
      puff(t, where, .09, 'pink', 'bandpass', rising ? 320 : 1100, .8, .16, .55, rising ? 1100 : 320)
    },

    /** A flat stone glancing off the water: a bright tick and one drop. Later skips pass a lower `level`. */
    skip(t: number, where: Placement, level: number) {
      puff(t, where, .1 * level, 'white', 'bandpass', 3400, 1.3, .001, .05)
      sing(t + .01, where, .045 * level, [[0, .035, 880, 1500, 1]])
    },

    /** A stone going under: a falling gulp, then the water closing over it. */
    plop(t: number, where: Placement, level: number) {
      sing(t, where, .11 * level, [[0, .1, 430, 170, 1]], true)
      splash(t + .03, where, .09 * level, .25)
    },

    /** A stone that lands on the ground. */
    stoneThud(t: number, where: Placement, level: number) {
      thump(t, where, .12 * level, 170, 90, .06)
      puff(t, where, .05 * level, 'white', 'bandpass', 2100, 1.2, .002, .04, undefined, false)
    },

    /** A fire catching: a rush of air that brightens, and the first few pops. */
    kindle(t: number, where: Placement, level: number) {
      puff(t, where, .15 * level, 'pink', 'lowpass', 320, .7, .12, .8, 1500)
      for (let i = 0; i < 3; i++) {
        puff(t + rand(.2, .9), where, .1 * level, 'white', 'bandpass', rand(1500, 3800), 1.5, .001, rand(.02, .05),
          undefined, false)
      }
    },

    /** Water on a fire: a hiss of steam that thins out. */
    douse(t: number, where: Placement, level: number) {
      puff(t, where, .15 * level, 'white', 'highpass', 2300, .5, .03, 1.4, 5200)
      puff(t + .02, where, .08 * level, 'pink', 'lowpass', 900, .6, .02, .5, 300)
    },

    /** One stroke of a canoe paddle: the blade pulling through the water, then drops falling from it. */
    stroke(t: number, where: Placement, level: number) {
      puff(t, where, .075 * level, 'white', 'lowpass', 1900, .7, .06, .38, 520)
      sing(t + .46, where, .028 * level, [[0, .03, 760, 1250, 1], [.08, .03, 840, 1400, .7]])
    },

    /** A wooden hull knocked: stepping into the canoe, or its bow meeting the bank. */
    knock(t: number, where: Placement, level: number) {
      thump(t, where, .15 * level, 215, 120, .09)
      thump(t + .07, where, .08 * level, 165, 100, .08)
    },

    /** A pennant run up or down its stick: a few snaps of cloth. */
    flag: (t: number, where: Placement, level: number) =>
      pulses(t, where, .09 * level, 'pink', 'bandpass', 950, .8, 4, .1, .07, .35),

    /** A paper boat set on the water. */
    paperBoat(t: number, where: Placement, level: number) {
      puff(t, where, .05 * level, 'white', 'bandpass', 2700, 1, .004, .06, undefined, false)
      sing(t + .05, where, .03 * level, [[0, .03, 700, 1150, 1]])
    },
  }
}
