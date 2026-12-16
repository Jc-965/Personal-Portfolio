// Placed one-shot sounds: birdsong, the voice of every animal, and the small noises of feet, water, and earth.
//
// Each sound is built from four primitives (a sung tone, a formant growl, a puff of filtered noise, a low thump)
// and leaves through `engine.spot`, which pans it, dulls it with distance, and sends a share to the reverb.
import type { AnimalType } from '../animals/animalDefinitions.ts'
import type { CallMood } from '../worldSignals.ts'
import { pick, rand, strike, type Engine, type NoiseColour, type Placement } from './engine.ts'

/** One note of a song: silence before it, its length, the pitch it glides from and to in hertz, and its loudness. */
type Syllable = [gap: number, length: number, from: number, to: number, level: number]

// Songbird phrases. Each builder returns fresh syllables with its own pitch and pacing, so no two songs match.
const SONGS = {
  // Two clear whistles, the second lower, like a chickadee.
  twoNote(): Syllable[] {
    const p = rand(3500, 4100)
    return [[0, rand(.28, .36), p, p * .99, 1], [rand(.08, .14), rand(.32, .4), p * .84, p * .83, .9]]
  },
  // A dry rattle on one pitch that speeds up, like a junco.
  trill(): Syllable[] {
    const p = rand(4100, 5200), count = Math.floor(rand(7, 13))
    return Array.from({ length: count }, (_, i): Syllable => [.034 - i * .0015, .05, p * 1.14, p * .9, .5 + i * .04])
  },
  // Rounded phrases that rise and fall, like a robin.
  warble(): Syllable[] {
    const p = rand(2300, 3000), count = Math.floor(rand(3, 6))
    return Array.from({ length: count }, (): Syllable =>
      [rand(.07, .13), rand(.11, .2), p * rand(.82, 1.2), p * rand(.82, 1.2), rand(.7, 1)])
  },
  // Two notes and a buzz, like a towhee.
  sweep(): Syllable[] {
    const p = rand(2900, 3600)
    const buzz = Array.from({ length: 6 }, (): Syllable => [.014, .04, p * 1.4, p * 1.2, .6])
    return [[0, .1, p, p * 1.3, 1], [.06, .09, p * .9, p * .9, .8], [.05, .04, p * 1.4, p * 1.2, .6], ...buzz]
  },
  // A falling, slowing staircase of whistles, like a canyon wren.
  cascade(): Syllable[] {
    const p = rand(4000, 4700), count = Math.floor(rand(7, 11))
    return Array.from({ length: count }, (_, i): Syllable => {
      const f = p * .935 ** i
      return [.03 + i * .006, .1 + i * .008, f, f * .86, 1 - i * .05]
    })
  },
  // A few thin, high notes that tail off, like a pipit over snow.
  thin(): Syllable[] {
    const p = rand(5100, 6000), count = Math.floor(rand(3, 5))
    const notes = Array.from({ length: count }, (): Syllable => [rand(.07, .11), .07, p, p * 1.04, .8])
    return [...notes, [.08, .16, p * .96, p * .78, .6]]
  },
  // A single contact call or two.
  chip(): Syllable[] {
    const p = rand(4000, 5000)
    return Array.from({ length: Math.random() < .5 ? 1 : 2 }, (): Syllable => [.09, .035, p * 1.2, p * .8, .8])
  },
  // Sharp, fast chips that mean danger.
  alarm(): Syllable[] {
    return Array.from({ length: Math.floor(rand(4, 7)) }, (): Syllable => [.055, .03, 5300, 3500, 1])
  },
  // Three bright rising notes.
  greet(): Syllable[] {
    const p = rand(3000, 3600)
    return [[0, .08, p, p * 1.2, .9], [.04, .08, p * 1.12, p * 1.35, .95], [.04, .14, p * 1.3, p * 1.5, 1]]
  },
}
type SongName = keyof typeof SONGS

/** The songs heard in each world: forest birds at the lake, wrens in the desert, thin calls on the glacier. */
const REPERTOIRE: readonly (readonly SongName[])[] = [
  ['twoNote', 'trill', 'warble', 'sweep', 'warble'],
  ['cascade', 'warble', 'chip', 'trill'],
  ['thin', 'chip', 'twoNote'],
]

export type Voices = ReturnType<typeof createVoices>

export function createVoices(engine: Engine, kind: number) {
  const { ctx } = engine
  const repertoire = REPERTOIRE[kind] ?? REPERTOIRE[0]

  /** Sing a run of syllables on one oscillator. Returns how long the run lasts. */
  const sing = (t: number, where: Placement, level: number, syllables: readonly Syllable[], essential = false) => {
    if (!engine.claim(essential)) return 0
    const tone = ctx.createOscillator(), amp = ctx.createGain(), out = engine.spot(where, level)
    amp.gain.setValueAtTime(0, t)
    let at = t
    for (const [gap, length, from, to, loud] of syllables) {
      at += Math.max(.005, gap)
      tone.frequency.setValueAtTime(from, at)
      tone.frequency.exponentialRampToValueAtTime(to, at + length)
      amp.gain.setValueAtTime(0, at)
      amp.gain.linearRampToValueAtTime(loud, at + Math.min(.012, length * .3))
      amp.gain.linearRampToValueAtTime(loud * .7, at + length * .7)
      amp.gain.linearRampToValueAtTime(0, at + length)
      at += length
    }
    tone.connect(amp).connect(out.input)
    tone.start(t)
    tone.stop(at + .03)
    engine.release(tone, amp, ...out.nodes)
    return at - t
  }

  /**
   * A voiced sound from a throat: a sawtooth that glides in pitch, shaped by one formant.
   *
   * `rough` is the rate in hertz of an amplitude flutter, which turns a tone into a growl.
   */
  const growl = (t: number, where: Placement, level: number, from: number, to: number, length: number,
    formant: number, rough = 0) => {
    if (!engine.claim(true)) return
    const cords = ctx.createOscillator(), mouth = ctx.createBiquadFilter(), amp = ctx.createGain()
    const out = engine.spot(where, level)
    cords.type = 'sawtooth'
    cords.frequency.setValueAtTime(from, t)
    cords.frequency.exponentialRampToValueAtTime(to, t + length)
    mouth.type = 'bandpass'
    mouth.frequency.value = formant
    mouth.Q.value = 1.6
    amp.gain.setValueAtTime(0, t)
    amp.gain.linearRampToValueAtTime(1, t + Math.min(.03, length * .25))
    amp.gain.linearRampToValueAtTime(.7, t + length * .6)
    amp.gain.linearRampToValueAtTime(0, t + length)
    cords.connect(mouth).connect(amp)
    const nodes = [mouth, amp, ...out.nodes]
    if (rough) {
      const flutter = ctx.createOscillator(), depth = ctx.createGain(), gate = ctx.createGain()
      flutter.frequency.value = rough
      depth.gain.value = .45
      gate.gain.value = .55
      flutter.connect(depth).connect(gate.gain)
      amp.connect(gate).connect(out.input)
      flutter.start(t)
      flutter.stop(t + length + .03)
      nodes.push(flutter, depth, gate)
    } else amp.connect(out.input)
    cords.start(t)
    cords.stop(t + length + .03)
    engine.release(cords, ...nodes)
  }

  /** A puff of filtered noise. `glide` moves the filter to a second frequency over the length of the puff. */
  const puff = (t: number, where: Placement, level: number, colour: NoiseColour, type: BiquadFilterType,
    frequency: number, q: number, attack: number, length: number, glide = frequency, essential = true) => {
    if (!engine.claim(essential)) return
    const source = engine.burst(t, length, colour), filter = ctx.createBiquadFilter(), amp = ctx.createGain()
    const out = engine.spot(where, level)
    filter.type = type
    filter.Q.value = q
    filter.frequency.setValueAtTime(frequency, t)
    if (glide !== frequency) filter.frequency.exponentialRampToValueAtTime(glide, t + length)
    strike(amp.gain, t, 1, attack, length)
    source.connect(filter).connect(amp).connect(out.input)
    engine.release(source, filter, amp, ...out.nodes)
  }

  /** A low thump: a foot on soft ground, a landing, a rabbit's warning. */
  const thump = (t: number, where: Placement, level: number, from: number, to: number, length: number) => {
    if (!engine.claim(true)) return
    const body = ctx.createOscillator(), amp = ctx.createGain(), out = engine.spot(where, level)
    body.frequency.setValueAtTime(from, t)
    body.frequency.exponentialRampToValueAtTime(to, t + length * .7)
    strike(amp.gain, t, 1, .004, length)
    body.connect(amp).connect(out.input)
    body.start(t)
    body.stop(t + length + .02)
    engine.release(body, amp, ...out.nodes)
  }

  /** Water thrown up and falling back: a wash of noise that darkens, then a few droplets. */
  const splash = (t: number, where: Placement, level: number, size: number) => {
    puff(t, where, level, 'white', 'lowpass', 4200, .7, .012, .25 + size * .3, 500)
    const drops = Math.round(1 + size * 3)
    for (let i = 0; i < drops; i++) {
      const f = rand(520, 950), at = t + .08 + i * rand(.05, .11)
      sing(at, where, level * .35, [[0, rand(.03, .05), f, f * rand(1.6, 2.1), 1]])
    }
  }

  // Each species answers a mood with its own sound. A call returns how long it lasts, in seconds.
  const calls: Record<AnimalType, (t: number, where: Placement, mood: CallMood) => number> = {
    bird(t, where, mood) {
      const song = mood === 'alarm' ? 'alarm' : mood === 'greet' ? 'greet' : mood === 'idle' ? 'chip' : pick(repertoire)
      return sing(t, where, .13, SONGS[song](), true)
    },
    deer(t, where, mood) {
      if (mood === 'alarm') {
        // A sharp snort through the nose and a short bark under it.
        puff(t, where, .4, 'pink', 'bandpass', 1150, 1.2, .006, .22)
        growl(t + .01, where, .3, 390, 240, .2, 820)
        return .25
      }
      if (mood === 'greet') {
        growl(t, where, .2, 430, 360, .26, 1100)
        return .26
      }
      growl(t, where, .18, 175, 130, .18, 520)
      return .18
    },
    capybara(t, where, mood) {
      if (mood === 'alarm') {
        growl(t, where, .26, 660, 450, .12, 1300)
        return .12
      }
      if (mood === 'song') {
        // A purr of soft clicks.
        const clicks = Array.from({ length: Math.floor(rand(5, 9)) }, (): Syllable => [.045, .014, 950, 820, 1])
        return sing(t, where, .12, clicks, true)
      }
      const squeaks = Array.from({ length: mood === 'greet' ? 3 : 2 }, (_, i): Syllable => {
        const f = rand(1250, 1500) * (mood === 'greet' ? 1 + i * .12 : 1)
        return [.06, rand(.06, .09), f, f * 1.3, 1]
      })
      return sing(t, where, .13, squeaks, true)
    },
    scotty(t, where, mood) {
      if (mood === 'greet') {
        // Three quick rising yips.
        for (let i = 0; i < 3; i++) growl(t + i * .14, where, .26, 470 + i * 45, 640 + i * 55, .09, 1500)
        return .4
      }
      if (mood === 'song') {
        growl(t, where, .2, 300, 450, .5, 1000)
        return .5
      }
      const barks = mood === 'alarm' ? 2 : 1
      for (let i = 0; i < barks; i++) {
        growl(t + i * .24, where, mood === 'alarm' ? .3 : .24, 340, 210, .13, 950)
        puff(t + i * .24, where, .1, 'white', 'bandpass', 1900, .9, .004, .08)
      }
      return barks * .24
    },
    rabbit(t, where, mood) {
      if (mood === 'alarm') {
        // Two beats of a hind foot on the ground.
        for (let i = 0; i < 2; i++) {
          thump(t + i * .17, where, .2, 96, 48, .13)
          puff(t + i * .17, where, .1, 'pink', 'lowpass', 600, .5, .002, .05)
        }
        return .32
      }
      if (mood === 'greet') {
        growl(t, where, .12, 300, 340, .08, 900)
        return .08
      }
      // Nibbling: a few faint ticks.
      for (let i = 0; i < 3; i++) puff(t + i * rand(.07, .1), where, .09, 'white', 'highpass', 3200, .5, .002, .03)
      return .3
    },
    tasmanianDevil(t, where, mood) {
      if (mood === 'alarm') {
        // The growl climbs into a rasping screech.
        growl(t, where, .34, 150, 110, .55, 1100, 41)
        puff(t, where, .16, 'white', 'bandpass', 2400, 1.1, .05, .5)
        return .55
      }
      if (mood === 'greet') {
        puff(t, where, .3, 'pink', 'lowpass', 700, .6, .02, .2)
        return .2
      }
      growl(t, where, .24, 86, 70, .75, 430, 26)
      return .75
    },
  }

  return {
    sing,
    growl,
    puff,
    thump,
    splash,

    /** A phrase of birdsong from the songs of this world. Returns its length in seconds. */
    birdsong(t: number, where: Placement, level: number, song: SongName = pick(repertoire)) {
      return sing(t, where, level, SONGS[song]())
    },

    /** The voice of an animal for a mood. Returns its length in seconds. */
    call(t: number, type: AnimalType, mood: CallMood, where: Placement) {
      if (mood === 'splash') {
        splash(t, where, .3, type === 'capybara' || type === 'deer' ? .8 : .3)
        return .5
      }
      return (calls[type] ?? calls.bird)(t, where, mood)
    },

    /** The far cry of a hawk: a hoarse whistle that falls. */
    hawk(t: number, where: Placement) {
      growl(t, where, .22, 2500, 1750, 1.1, 2700)
      puff(t, where, .06, 'white', 'bandpass', 3000, 2, .1, 1)
    },

    /** One croak of a frog: a low buzzing pulse. */
    frog(t: number, where: Placement) {
      const pitch = rand(190, 260)
      growl(t, where, .2, pitch, pitch * .9, rand(.16, .26), pitch * 3.2, 34)
    },

    /** Ice under strain: a low groan, then one or two sharp cracks. */
    ice(t: number, where: Placement) {
      puff(t, where, .5, 'brown', 'bandpass', 170, 6, .25, 1.4, 105)
      for (let i = 0; i < (Math.random() < .5 ? 1 : 2); i++) {
        puff(t + 1 + i * rand(.12, .3), where, .3, 'white', 'highpass', 2600, .5, .001, .06)
      }
    },

    /** A pop from a fire: a tick of bright noise with a small body under it. */
    pop(t: number, where: Placement, level: number) {
      puff(t, where, level, 'white', 'bandpass', rand(1500, 3800), 1.5, .001, rand(.02, .05), undefined, false)
    },
  }
}
