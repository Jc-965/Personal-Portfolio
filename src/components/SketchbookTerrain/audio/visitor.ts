// What the visitor does, made audible: footsteps, the landing after a jump, the whistle, the brush working the
// ground, the camera shutter, the change between the view from above and the walk, and the things they use.
import type { RefObject } from 'react'
import type { Camera } from 'three'
import { RUN_SPEED, WALK_SPEED, classifySurface } from '../controls.ts'
import type { TerrainHeightSampler } from '../sketchbookCamera.ts'
import { signals, type CueKind, type Surface } from '../worldSignals.ts'
import { clamp, rand, type Engine, type Placement } from './engine.ts'
import type { Foley } from './foley.ts'
import type { Voices } from './voices.ts'

// What the brush sounds like in each mode: rumble level, its filter, and the level of loose grit. The other names
// are the ones the brush buttons show.
const STROKES: Record<string, { rumble: number; tone: number; q: number; grit: number }> = {
  raise: { rumble: .17, tone: 120, q: .7, grit: .15 },
  lower: { rumble: .12, tone: 230, q: 7, grit: .12 },
  flatten: { rumble: .11, tone: 150, q: 1, grit: .17 },
  smooth: { rumble: .05, tone: 130, q: .7, grit: .03 },
  noise: { rumble: .1, tone: 170, q: 2, grit: .24 },
}
STROKES.restore = STROKES.smooth
STROKES.dig = STROKES.lower
STROKES.roughen = STROKES.noise
// What the ground under the brush adds: how much of the rumble and grit it keeps, and a band of scraping noise.
// Snow squeaks, sand pours with a hiss, rock rattles, and water gurgles.
const GROUNDS: Record<Surface, { rumble: number; grit: number; scrape: number; band: number; q: number }> = {
  grass: { rumble: 1, grit: 1, scrape: 0, band: 2000, q: 1 },
  forest: { rumble: 1, grit: .9, scrape: .012, band: 2600, q: .8 },
  rock: { rumble: .8, grit: 1.5, scrape: .03, band: 1800, q: 2 },
  snow: { rumble: .35, grit: .15, scrape: .075, band: 1100, q: 1.4 },
  sand: { rumble: .55, grit: .4, scrape: .065, band: 2700, q: .7 },
  water: { rumble: .4, grit: .1, scrape: .06, band: 850, q: 1.2 },
}
const now = () => performance.now() / 1000

export type Visitor = ReturnType<typeof createVisitor>

export function createVisitor(engine: Engine, voices: Voices, foley: Foley, kind: number,
  camera: RefObject<Camera | null>, sample: TerrainHeightSampler) {
  const { ctx } = engine
  const { white, brown } = engine.noise

  // The brush plays four looping beds through one panner that follows the stroke.
  const brushPan = ctx.createStereoPanner()
  brushPan.connect(engine.ambience)
  const bed = (buffer: AudioBuffer, type: BiquadFilterType, frequency: number, q: number) => {
    const source = engine.loop(buffer), filter = ctx.createBiquadFilter(), level = ctx.createGain()
    filter.type = type
    filter.frequency.value = frequency
    filter.Q.value = q
    level.gain.value = 0
    source.connect(filter).connect(level).connect(brushPan)
    return { source, filter, level }
  }
  const rumble = bed(brown, 'lowpass', 110, .7)
  const grit = bed(engine.clicks(3, 400, .02), 'bandpass', 2100, .8)
  const hiss = bed(white, 'highpass', 3600, .5)
  const scrape = bed(white, 'bandpass', 2000, 1)
  const beds = [rumble, grit, hiss, scrape]

  // The sound of each thing a visitor uses, and the distance at which it falls to half loudness.
  const cues: Record<CueKind, [play: (t: number, where: Placement, level: number) => void, reach: number]> = {
    skip: [foley.skip, 16],
    plop: [foley.plop, 16],
    thud: [foley.stoneThud, 12],
    kindle: [foley.kindle, 8],
    douse: [foley.douse, 8],
    paddle: [foley.stroke, 6],
    hull: [foley.knock, 6],
    flag: [foley.flag, 8],
    paper: [foley.paperBoat, 5],
    creak: [(t, where) => foley.creak(t, where), 5],
  }

  // A sound at the listener's own feet.
  const near: Placement = { pan: 0, gain: .5, cutoff: 14000, send: .06, distance: 0 }
  let footfalls = signals.footfalls, landings = signals.landings
  let whistled = signals.whistleAt, snapped = signals.shutterAt, mode = signals.mode
  let leftFoot = false
  let brushX = 0, brushZ = 0, brushMove = 0, ground: Surface = 'grass', nextBubble = 0

  const glide = (param: AudioParam, value: number, t: number, constant: number) =>
    param.setTargetAtTime(value, t, constant)

  // One footstep. `weight` is 1 at a walk, more at a run or on a landing, and it brightens the step as well.
  const footstep = (t: number, surface: Surface, weight: number) => {
    leftFoot = !leftFoot
    near.pan = leftFoot ? -.14 : .14
    near.cutoff = 9000 + 5000 * Math.min(1, weight)
    if (surface === 'water') {
      // Wading: the leg pushes through, and a faster stride throws more water.
      voices.splash(t, near, .15 * weight, .15 + .25 * (weight - .8))
      voices.thump(t, near, .1 * weight, 120, 70, .08)
    } else if (surface === 'snow') {
      // Snow packs down with a creak that rises in pitch, under a dusting of loose crystals.
      voices.puff(t, near, .13 * weight, 'white', 'bandpass', 750, 1.1, .01, .16, 1500)
      voices.puff(t + .03, near, .05 * weight, 'white', 'highpass', 4200, .5, .02, .1, undefined, false)
      voices.thump(t, near, .08 * weight, 90, 60, .08)
    } else if (surface === 'rock') {
      voices.puff(t, near, .12 * weight, 'white', 'bandpass', 1900, 1.2, .002, .05)
      voices.thump(t, near, .1 * weight, 160, 90, .05)
      voices.puff(t + .03, near, .05 * weight, 'pink', 'bandpass', 900, .8, .01, .08, undefined, false)
    } else if (surface === 'sand') {
      voices.puff(t, near, .11 * weight, 'white', 'bandpass', 1300, .7, .014, .13, 900)
    } else {
      voices.thump(t, near, .2 * weight, 108, 60, .09)
      if (surface === 'forest') {
        // Needles and small twigs give under the foot, and now and then one snaps.
        for (let i = 0; i < 2; i++) {
          voices.puff(t + rand(0, .07), near, .05 * weight, 'white', 'bandpass', rand(2500, 5000), 2, .001, .02,
            undefined, false)
        }
        if (Math.random() < .12) voices.puff(t + .02, near, .12, 'white', 'bandpass', 1800, 3, .001, .035)
      } else voices.puff(t, near, .045 * weight, 'white', 'highpass', 2600, .5, .012, .07, undefined, false)
    }
  }

  // Two notes, the second a third higher, sent dry to the listener and into the echo off the hills.
  const whistle = (t: number) => {
    if (!engine.claim(true)) return
    const tone = ctx.createOscillator(), amp = ctx.createGain(), send = ctx.createGain()
    tone.frequency.setValueAtTime(1480, t)
    tone.frequency.setValueAtTime(1660, t + .2)
    tone.frequency.linearRampToValueAtTime(1760, t + .3)
    amp.gain.setValueAtTime(0, t)
    amp.gain.linearRampToValueAtTime(.058, t + .03)
    amp.gain.linearRampToValueAtTime(0, t + .17)
    amp.gain.setValueAtTime(0, t + .2)
    amp.gain.linearRampToValueAtTime(.068, t + .24)
    amp.gain.linearRampToValueAtTime(.048, t + .42)
    amp.gain.linearRampToValueAtTime(0, t + .52)
    send.gain.value = .9
    tone.connect(amp).connect(engine.ambience)
    amp.connect(send).connect(engine.echo)
    tone.start(t)
    tone.stop(t + .56)
    engine.release(tone, amp, send)
    engine.busyUntil = Math.max(engine.busyUntil, t + 1.5)
  }

  // The brush: earth rumbles where the stroke is, loose material rattles as it moves, and the ground under it
  // colours both. Digging into water gurgles and sends up bubbles.
  const steerBrush = (t: number, audible: boolean) => {
    const brush = signals.brush, scene = engine.scene
    const working = brush.active && signals.mode === 'sculpt'
    // The piece thins out under a long bout of sculpting and comes back a few seconds after it ends.
    scene.sculpting += ((working ? 1 : 0) - scene.sculpting) * (working ? .04 : .02)
    if (working && audible) {
      const stroke = STROKES[brush.mode] ?? STROKES.raise
      const height = sample(brush.x, brush.z)
      ground = classifySurface(brush.x, brush.z, height, kind)
      const under = GROUNDS[ground]
      brushMove += (Math.min(1, Math.hypot(brush.x - brushX, brush.z - brushZ) * 2) - brushMove) * .3
      const where = engine.place(camera.current, brush.x, height, brush.z, 60)
      const size = clamp(.6 + brush.radius * .06, .6, 1.3), motion = .45 + .55 * brushMove
      glide(brushPan.pan, where.pan, t, .08)
      glide(rumble.level.gain, stroke.rumble * under.rumble * size * (.5 + where.gain), t, .1)
      glide(rumble.filter.frequency, stroke.tone, t, .1)
      glide(rumble.filter.Q, stroke.q, t, .1)
      glide(grit.level.gain, stroke.grit * under.grit * size * motion, t, .08)
      glide(hiss.level.gain, (brush.mode === 'smooth' ? .06 : brush.mode === 'flatten' ? .012 : 0) * motion, t, .1)
      glide(scrape.level.gain, under.scrape * size * motion, t, .1)
      // Water wobbles as it is stirred. The other grounds hold their band.
      glide(scrape.filter.frequency, under.band * (ground === 'water' ? 1 + .35 * Math.sin(t * 9) : 1), t, .06)
      glide(scrape.filter.Q, under.q, t, .1)
      if (ground === 'water' && t >= nextBubble) {
        const pitch = rand(260, 520)
        voices.sing(t + .02, where, .07, [[0, rand(.03, .06), pitch, pitch * rand(1.5, 2.2), 1]])
        nextBubble = t + rand(.12, .45)
      }
    } else {
      glide(rumble.level.gain, 0, t, .16)
      glide(grit.level.gain, 0, t, .1)
      glide(hiss.level.gain, 0, t, .14)
      glide(scrape.level.gain, 0, t, .14)
    }
    brushX = brush.x
    brushZ = brush.z
  }

  return {
    /** Play what the visitor did since the last tick. With `audible` false it only keeps its counters in step. */
    tick(t: number, audible: boolean) {
      // One footstep per counted footfall. A run lands harder than a walk.
      const steps = signals.footfalls - footfalls, drops = signals.landings - landings
      footfalls = signals.footfalls
      landings = signals.landings
      const pace = clamp(.75 + .5 * (signals.walkSpeed - WALK_SPEED * .6) / (RUN_SPEED - WALK_SPEED * .6), .75, 1.3)
      if (audible && steps < 4) for (let i = 0; i < steps; i++) footstep(t + .02 + i * .09, signals.surface, pace)
      if (audible && drops > 0 && drops < 3) {
        near.pan = 0
        voices.thump(t + .02, near, .3, 92, 42, .2)
        footstep(t + .02, signals.surface, 1.4)
      }
      if (signals.whistleAt !== whistled) {
        whistled = signals.whistleAt
        if (audible && now() - whistled < 1.5) whistle(t + .03)
      }
      if (signals.shutterAt !== snapped) {
        snapped = signals.shutterAt
        near.pan = 0
        near.cutoff = 14000
        if (audible && now() - snapped < 1.5) foley.shutter(t + .02, near)
      }
      // The things the visitor used since the last tick. A cue that waited while the sound was off is dropped.
      while (signals.cues.length) {
        const asked = signals.cues.shift()!
        if (!audible || now() - asked.time > 1.5) continue
        const [play, reach] = cues[asked.kind]
        play(t + .02, engine.place(camera.current, asked.x, asked.y, asked.z, reach), asked.level)
      }
      // The view rises into the sky for sculpting and sinks to the ground for the walk.
      if (signals.mode !== mode) {
        near.pan = 0
        near.cutoff = 14000
        const between = mode !== 'ridge' && signals.mode !== 'ridge'
        if (audible && between) foley.whoosh(t + .02, near, signals.mode === 'sculpt')
        mode = signals.mode
      }
    },

    /** Steer the looping beds of the brush. Call it about ten times a second. */
    steer: steerBrush,

    dispose() {
      for (const one of beds) one.source.stop()
    },
  }
}
