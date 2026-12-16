// The audio context, the master chain, the shared reverb, and the helpers that every sound uses.
//
// Signal flow: instruments feed the music bus and ambient sources feed the ambience bus. Both can send to one
// convolution reverb. The three meet in the master chain: equaliser, compressor, limiter, ceiling, output fader.
import { Vector3, type Camera } from 'three'
import type { Mood } from '../atmosphere.ts'

/** The most one-shot voices that may sound at once. Looping beds and the pad are not counted. */
export const MAX_VOICES = 24
// Decorative voices stop being admitted here, which leaves headroom for the notes that carry the piece.
const DETAIL_VOICES = 20
// The output never exceeds this sample value, which is about -3.6 dBFS.
const CEILING = .66

export const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12)
export const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))
export const rand = (low: number, high: number) => low + Math.random() * (high - low)
export const pick = <T>(list: readonly T[], random: () => number = Math.random) =>
  list[Math.floor(random() * list.length) % list.length]

/** A percussive envelope: a quick rise to `peak`, then an exponential fall that is silent `length` seconds in. */
export function strike(gain: AudioParam, t: number, peak: number, attack: number, length: number) {
  gain.setValueAtTime(0, t)
  gain.linearRampToValueAtTime(Math.max(.0002, peak), t + attack)
  gain.exponentialRampToValueAtTime(.0001, t + length)
}

export type NoiseColour = 'white' | 'pink' | 'brown'

/** Where a sound sits for the listener. `place` reuses one object, so read it before the next call. */
export interface Placement {
  /** Stereo position, -1 left to 1 right. */
  pan: number
  /** Loudness from distance, 1 beside the listener and falling toward 0. */
  gain: number
  /** Low-pass cutoff in hertz. Distant sounds lose their highs. */
  cutoff: number
  /** Share sent to the reverb, which grows with distance. */
  send: number
  distance: number
}

// Loopable noise. The tail is cross-faded into extra samples that follow the loop point, so the loop has no click.
function noiseBuffer(ctx: BaseAudioContext, seconds: number, colour: NoiseColour) {
  const length = Math.floor(ctx.sampleRate * seconds), fade = Math.floor(ctx.sampleRate * .06)
  const raw = new Float32Array(length + fade)
  let b0 = 0, b1 = 0, b2 = 0, walk = 0
  for (let i = 0; i < raw.length; i++) {
    const white = Math.random() * 2 - 1
    if (colour === 'white') raw[i] = white * .6
    else if (colour === 'pink') {
      // Three one-pole filters approximate the 3 dB per octave slope of pink noise.
      b0 = .99765 * b0 + white * .099046
      b1 = .963 * b1 + white * .2965164
      b2 = .57 * b2 + white * 1.0526913
      raw[i] = (b0 + b1 + b2 + white * .1848) * .16
    } else {
      walk = (walk + .02 * white) / 1.02
      raw[i] = walk * 3.2
    }
  }
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate)
  const data = buffer.getChannelData(0)
  data.set(raw.subarray(0, length))
  for (let i = 0; i < fade; i++) {
    const t = i / fade
    data[i] = raw[i] * Math.sqrt(t) + raw[length + i] * Math.sqrt(1 - t)
  }
  return buffer
}

// Sparse clicks of random size over a faint hiss. Few clicks per second reads as vinyl, many as gravel.
function clickBuffer(ctx: BaseAudioContext, seconds: number, perSecond: number, hiss: number) {
  const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate)
  const data = buffer.getChannelData(0), chance = perSecond / ctx.sampleRate
  let ring = 0
  for (let i = 0; i < data.length; i++) {
    if (Math.random() < chance) ring = (Math.random() * 2 - 1) * Math.random() ** 2
    data[i] = ring + (Math.random() * 2 - 1) * hiss
    ring *= .72
  }
  return buffer
}

// A stereo noise tail that darkens as it decays, which a convolver turns into a soft hall. The noise comes from a
// seeded generator, so the hall rings the same notes in every session and the measured levels hold.
function impulseResponse(ctx: BaseAudioContext, seconds: number) {
  const length = Math.floor(ctx.sampleRate * seconds), onset = ctx.sampleRate * .012
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate)
  let seed = 20261215
  for (let channel = 0; channel < 2; channel++) {
    const data = buffer.getChannelData(channel)
    let low = 0
    for (let i = 0; i < length; i++) {
      const t = i / length
      seed = (seed * 1664525 + 1013904223) >>> 0
      low += (.55 - .44 * t) * (seed / 0x80000000 - 1 - low)
      data[i] = low * Math.min(1, i / onset) * (1 - t) ** 2 * Math.exp(-3.2 * t)
    }
  }
  return buffer
}

// A tanh curve that is close to linear at normal levels and can never pass the ceiling.
function ceilingCurve() {
  const curve = new Float32Array(1025)
  for (let i = 0; i < curve.length; i++) curve[i] = CEILING * Math.tanh((i / 512 - 1) / CEILING)
  return curve
}

const REVERB_SECONDS: Record<Mood, number> = { golden: 2.6, morning: 2.2, dusk: 3.8 }

/** Gain of each layer for one world at one hour, which evens out the loudness between worlds. */
export interface LayerTrim { nature: number; music: number }

// Gain of the two buses before the per-world trim, and of the whole mix after the ceiling. Together they put the
// nature bed near -34 LUFS and the music near -35 LUFS, so the piece sits just under the birds, the water, and
// the calls, and the whole mix stays in the background of the page.
const NATURE_GAIN = .72
const MUSIC_GAIN = .21
const OUTPUT_GAIN = .42

export type Engine = ReturnType<typeof createEngine>

export function createEngine(mood: Mood, trim: LayerTrim = { nature: 1, music: 1 }) {
  const ctx = new AudioContext()
  const noise: Record<NoiseColour, AudioBuffer> = {
    white: noiseBuffer(ctx, 3, 'white'),
    pink: noiseBuffer(ctx, 4, 'pink'),
    brown: noiseBuffer(ctx, 4, 'brown'),
  }

  // Master chain. The shelves keep the low end light and the top soft before the dynamics stages.
  const sum = ctx.createGain()
  const rumble = ctx.createBiquadFilter()
  rumble.type = 'highpass'
  rumble.frequency.value = 32
  const lows = ctx.createBiquadFilter()
  lows.type = 'lowshelf'
  lows.frequency.value = 120
  lows.gain.value = -2.5
  const highs = ctx.createBiquadFilter()
  highs.type = 'highshelf'
  highs.frequency.value = 7000
  highs.gain.value = -1.5
  const glue = ctx.createDynamicsCompressor()
  glue.threshold.value = -18
  glue.knee.value = 12
  glue.ratio.value = 2
  glue.attack.value = .02
  glue.release.value = .28
  const limiter = ctx.createDynamicsCompressor()
  limiter.threshold.value = -9
  limiter.knee.value = 2
  limiter.ratio.value = 20
  limiter.attack.value = .003
  limiter.release.value = .14
  // A compressor node adds make-up gain by itself, and the trims set how much of it is kept. With these values a
  // quiet signal leaves the chain about 5 dB louder than it entered, and a full-scale one about 6 dB quieter.
  const glueTrim = ctx.createGain(), limiterTrim = ctx.createGain()
  glueTrim.gain.value = .72
  limiterTrim.gain.value = 1
  const ceiling = ctx.createWaveShaper()
  ceiling.curve = ceilingCurve()
  const level = ctx.createGain(), output = ctx.createGain()
  level.gain.value = OUTPUT_GAIN
  output.gain.value = 0
  sum.connect(rumble).connect(lows).connect(highs).connect(glue).connect(glueTrim).connect(limiter)
    .connect(limiterTrim).connect(ceiling).connect(level).connect(output).connect(ctx.destination)

  // Shared reverb. Dusk gets the longest tail.
  const reverb = ctx.createGain()
  const hall = ctx.createConvolver()
  hall.buffer = impulseResponse(ctx, REVERB_SECONDS[mood])
  const hallLevel = ctx.createGain()
  hallLevel.gain.value = mood === 'dusk' ? .62 : .5
  reverb.connect(hall).connect(hallLevel).connect(sum)

  // The ambience bus passes through one low-pass on its way to the master. It stays open except on snow, which
  // swallows the high end of every sound around the listener.
  const ambience = ctx.createGain()
  ambience.gain.value = 0
  const air = ctx.createBiquadFilter()
  air.frequency.value = 18000
  air.Q.value = .3
  ambience.connect(air).connect(sum)

  // Echo off the hills: one delayed, duller copy on the far side, and a fainter second one. Placed sounds send to
  // it in proportion to how enclosed the listener is, and the whistle always does.
  const echo = ctx.createGain()
  const echoDelay = ctx.createDelay(1), echoTone = ctx.createBiquadFilter(), echoLevel = ctx.createGain()
  const echoAgain = ctx.createGain(), echoSide = ctx.createStereoPanner()
  echoDelay.delayTime.value = .36
  echoTone.frequency.value = 1900
  echoLevel.gain.value = .4
  echoAgain.gain.value = .3
  echoSide.pan.value = -.45
  echo.connect(echoDelay).connect(echoTone).connect(echoLevel).connect(echoSide).connect(ambience)
  echoLevel.connect(reverb)
  echoTone.connect(echoAgain).connect(echoDelay)

  // The music bus passes through the tape: a short delay whose length drifts slowly (wow) and quickly (flutter),
  // which bends the pitch by a few cents, then a gentle low-pass.
  const music = ctx.createGain()
  music.gain.value = 0
  const tape = ctx.createDelay(.05)
  tape.delayTime.value = .006
  const wow = ctx.createOscillator(), wowDepth = ctx.createGain()
  wow.frequency.value = .43
  wowDepth.gain.value = .0009
  wow.connect(wowDepth).connect(tape.delayTime)
  const flutter = ctx.createOscillator(), flutterDepth = ctx.createGain()
  flutter.frequency.value = 6.3
  flutterDepth.gain.value = .000022
  flutter.connect(flutterDepth).connect(tape.delayTime)
  wow.start()
  flutter.start()
  const warmth = ctx.createBiquadFilter(), brightness = mood === 'morning' ? 9200 : mood === 'dusk' ? 6200 : 7600
  warmth.frequency.value = brightness
  warmth.Q.value = .5
  music.connect(tape).connect(warmth).connect(sum)

  const offset = new Vector3(), right = new Vector3()
  const placement: Placement = { pan: 0, gain: 1, cutoff: 16000, send: .1, distance: 0 }

  const engine = {
    ctx,
    noise,
    /** Instruments connect here. */
    music,
    /** Ambient sources connect here. */
    ambience,
    /** Input of the shared reverb. */
    reverb,
    /** One-shot voices that are sounding now. */
    voices: 0,
    /** Input of the hillside echo. */
    echo,
    /** Audio time until which an animal call or the whistle is sounding. The lead rests until then. */
    busyUntil: 0,
    /** How enclosed by high ground the listener is, 0 in the open to 1 under cliffs. It adds reverb and echo. */
    space: 0,
    /**
     * What is going on around the listener, each 0 to 1. The ambience writes it and the piece arranges by it:
     * `tension` rises when animals take fright, `sculpting` while the visitor keeps working the ground, and
     * `hearth` while they rest by the fire.
     */
    scene: { tension: 0, sculpting: 0, hearth: 0 },

    /** Reserve a voice. Decorative sounds are refused first, so the essential ones still fit under the cap. */
    claim(essential = false) {
      if (engine.voices >= (essential ? MAX_VOICES : DETAIL_VOICES)) return false
      engine.voices++
      return true
    },

    /** Free a claimed voice when its source ends, and disconnect every node it used. */
    release(source: AudioScheduledSourceNode, ...nodes: AudioNode[]) {
      source.onended = () => {
        source.disconnect()
        for (const node of nodes) node.disconnect()
        engine.voices--
      }
    },

    /** A looping noise source that starts at a random point of the shared buffer. */
    loop(buffer: AudioBuffer, rate = 1) {
      const source = ctx.createBufferSource()
      source.buffer = buffer
      source.loop = true
      source.playbackRate.value = rate
      source.start(0, Math.random() * buffer.duration)
      return source
    },

    /** A short slice of noise from a random point of the shared buffer. It ends by itself after `length` seconds. */
    burst(t: number, length: number, colour: NoiseColour = 'white') {
      const source = ctx.createBufferSource(), buffer = noise[colour]
      source.buffer = buffer
      source.start(t, Math.random() * (buffer.duration - length - .05), length)
      return source
    },

    /** A crackle loop: sparse for vinyl, dense for gravel. */
    clicks: (seconds: number, perSecond: number, hiss: number) => clickBuffer(ctx, seconds, perSecond, hiss),

    /**
     * Work out pan, loudness, tone, and reverb send for a world position heard from the camera.
     *
     * `reach` is the distance at which the sound falls to half loudness.
     */
    place(camera: Camera | null, x: number, y: number, z: number, reach = 10): Placement {
      if (!camera) {
        placement.pan = 0
        placement.gain = .5
        placement.cutoff = 6000
        placement.send = .3
        placement.distance = reach
        return placement
      }
      offset.set(x, y, z).sub(camera.position)
      const distance = offset.length()
      right.setFromMatrixColumn(camera.matrixWorld, 0)
      // A source right beside the listener sits in the middle, whatever its bearing.
      placement.pan = distance > .001 ? clamp(offset.dot(right) / distance, -1, 1) * .85 * Math.min(1, distance / 2) : 0
      placement.gain = reach / (reach + distance)
      placement.cutoff = 900 + 15000 / (1 + distance / 16)
      placement.send = clamp(.1 + distance / 80, .1, .7)
      placement.distance = distance
      return placement
    },

    /**
     * Build the output stage of a placed one-shot: low-pass, panner, and a reverb send.
     *
     * Connect the voice to `input`, and pass `nodes` to `release` so they are disconnected afterwards.
     */
    spot(where: Placement, level = 1) {
      const input = ctx.createBiquadFilter()
      input.frequency.value = where.cutoff
      input.Q.value = .4
      const pan = ctx.createStereoPanner()
      pan.pan.value = where.pan
      const dry = ctx.createGain()
      dry.gain.value = where.gain * level
      const send = ctx.createGain()
      send.gain.value = Math.min(1, where.send * (1 + engine.space * 1.2))
      input.connect(pan).connect(dry).connect(ambience)
      dry.connect(send).connect(reverb)
      const nodes: AudioNode[] = [input, pan, dry, send]
      // Among cliffs a sound comes back from the rock.
      if (engine.space > .08) {
        const bounce = ctx.createGain()
        bounce.gain.value = engine.space * .6
        dry.connect(bounce).connect(echo)
        nodes.push(bounce)
      }
      return { input, nodes }
    },

    /** Set how much of the high end the ambience keeps: 1 in the open air, toward 0 on deep snow. */
    setAir(open: number, t: number) {
      air.frequency.setTargetAtTime(5200 + 12800 * open, t, .8)
    },

    /** Darken the tape a little, 0 to 1, for the warm arrangement by the fire. */
    setWarmth(amount: number, t: number) {
      warmth.frequency.setTargetAtTime(brightness * (1 - .32 * amount), t, 1.2)
    },

    /** Fade each layer in or out. */
    setLayers(nature: boolean, song: boolean) {
      const t = ctx.currentTime
      ambience.gain.setTargetAtTime(nature ? NATURE_GAIN * trim.nature : 0, t, .18)
      music.gain.setTargetAtTime(song ? MUSIC_GAIN * trim.music : 0, t, .22)
    },

    /** Fade the whole output, which hides the click of a suspend or a resume. */
    fade(up: boolean) {
      const t = ctx.currentTime
      output.gain.cancelScheduledValues(t)
      output.gain.setTargetAtTime(up ? 1 : 0, t, up ? .2 : .045)
    },

    close() {
      wow.stop()
      flutter.stop()
      void ctx.close()
    },
  }
  return engine
}
