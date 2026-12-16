// The instruments of the piece. Every one is synthesized, apart from the lead, which plays the clarinet samples
// and falls back to a synthesized reed when they cannot be loaded.
//
// Each function schedules one note at audio time `t` into the channel `out`. Velocities run from 0 to 1.
import { hz, strike, type Engine } from './engine.ts'

// Eight sustained clarinet notes, 1.5 seconds each, laid end to end in one file.
const CLARINET_URL = '/sounds/clarinet.mp3?v=2'
const CLARINET_NOTES = [50, 53, 58, 62, 65, 70, 74, 77]
const CLARINET_SLOT = 1.5

// Two-operator FM voices. `ratio` is modulator over carrier frequency, `bite` and `body` are the modulation index
// at the attack and in the sustain, the decays are time constants in seconds, and `sustain` is the share of the
// peak that a held note settles to.
const FM_TONES = {
  // Warm electric piano: a unison modulator gives a soft bark that mellows quickly.
  epiano: { ratio: 1, bite: 1.5, body: .2, biteDecay: .18, decay: .75, sustain: .34, release: .14, level: .19 },
  // Glassy keys: a high modulator ratio rings like struck glass.
  glass: { ratio: 3.5, bite: 1.8, body: .25, biteDecay: .32, decay: 1.3, sustain: .14, release: .4, level: .12 },
  // Small bell for sparkles: an inharmonic ratio, no sustain.
  bell: { ratio: 2.76, bite: 1.5, body: .15, biteDecay: .45, decay: .8, sustain: 0, release: .35, level: .085 },
}
export type FmTone = keyof typeof FM_TONES

export type Instruments = ReturnType<typeof createInstruments>

export function createInstruments(engine: Engine) {
  const { ctx } = engine
  const plucks = new Map<number, { buffer: AudioBuffer; rate: number }>()
  let clarinet: AudioBuffer | null = null
  let clarinetRequested = false
  // Odd harmonics give the hollow tone of a reed. Shared by the fallback lead.
  const reedShape = new Float32Array([0, 1, .05, .36, .02, .14, 0, .05])
  const reedWave = ctx.createPeriodicWave(new Float32Array(reedShape.length), reedShape)
  const padShape = new Float32Array([0, 1, .42, .2, .1, .05, .03])
  const padWave = ctx.createPeriodicWave(new Float32Array(padShape.length), padShape)

  // Karplus-Strong string, rendered once per pitch: a burst of soft noise circulates through a delay line, and an
  // averaging filter wears the highs away on every pass, the way a plucked nylon string settles.
  const pluckBuffer = (midi: number) => {
    const cached = plucks.get(midi)
    if (cached) return cached
    const period = ctx.sampleRate / hz(midi)
    // The averaging filter adds half a sample of delay, and the playback rate corrects what rounding leaves over.
    const n = Math.max(2, Math.round(period - .5))
    const length = Math.floor(ctx.sampleRate * 1.2), tail = Math.floor(ctx.sampleRate * .04)
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate), data = buffer.getChannelData(0)
    const line = new Float32Array(n)
    let soft = 0, mean = 0
    for (let i = 0; i < n; i++) {
      soft += .5 * (Math.random() * 2 - 1 - soft)
      line[i] = soft
      mean += soft / n
    }
    for (let i = 0; i < n; i++) line[i] -= mean
    for (let i = 0, p = 0; i < length; i++) {
      const next = (p + 1) % n
      data[i] = line[p] * Math.min(1, (length - i) / tail)
      line[p] = (line[p] + line[next]) * .4985
      p = next
    }
    const made = { buffer, rate: (n + .5) / period }
    plucks.set(midi, made)
    return made
  }

  return {
    /** Fetch and decode the clarinet samples. Safe to call again: the request is made once. */
    loadClarinet() {
      if (clarinetRequested) return
      clarinetRequested = true
      fetch(CLARINET_URL)
        .then(response => response.ok ? response.arrayBuffer() : Promise.reject(new Error(response.statusText)))
        .then(bytes => ctx.decodeAudioData(bytes))
        .then(buffer => { clarinet = buffer })
        // Offline, or the codec is unsupported. The lead keeps using the synthesized reed.
        .catch(() => { clarinet = null })
    },

    /** An FM key or bell note. */
    fm(out: AudioNode, tone: FmTone, t: number, midi: number, length: number, velocity: number, essential = true) {
      if (!engine.claim(essential)) return
      const shape = FM_TONES[tone], f = hz(midi)
      const carrier = ctx.createOscillator(), modulator = ctx.createOscillator()
      const index = ctx.createGain(), amp = ctx.createGain()
      carrier.frequency.value = f
      modulator.frequency.value = f * shape.ratio
      // Harder notes start brighter, as a struck tine does.
      index.gain.setValueAtTime(f * shape.bite * (.35 + .65 * velocity), t)
      index.gain.setTargetAtTime(f * shape.body, t, shape.biteDecay)
      modulator.connect(index).connect(carrier.frequency)
      const peak = velocity * shape.level
      amp.gain.setValueAtTime(0, t)
      amp.gain.linearRampToValueAtTime(peak, t + .008)
      amp.gain.setTargetAtTime(peak * shape.sustain, t + .008, shape.decay)
      amp.gain.setTargetAtTime(0, t + length, shape.release)
      carrier.connect(amp).connect(out)
      const end = t + length + shape.release * 3.5
      carrier.start(t)
      modulator.start(t)
      carrier.stop(end)
      modulator.stop(end)
      engine.release(carrier, modulator, index, amp)
    },

    /** A plucked nylon string. A `length` shorter than the ring of the string damps it, like a resting hand. */
    pluck(out: AudioNode, t: number, midi: number, length: number, velocity: number, essential = true) {
      if (!engine.claim(essential)) return
      const { buffer, rate } = pluckBuffer(midi)
      const source = ctx.createBufferSource(), amp = ctx.createGain()
      source.buffer = buffer
      source.playbackRate.value = rate
      amp.gain.setValueAtTime(velocity * .42, t)
      amp.gain.setTargetAtTime(0, t + length, .07)
      source.connect(amp).connect(out)
      source.start(t)
      source.stop(t + Math.min(length + .4, buffer.duration))
      engine.release(source, amp)
    },

    /** A round bass note: a sine with a little triangle an octave up, so it still reads on small speakers. */
    bass(out: AudioNode, t: number, midi: number, length: number, velocity: number) {
      if (!engine.claim(true)) return
      const low = ctx.createOscillator(), upper = ctx.createOscillator()
      const colour = ctx.createGain(), tone = ctx.createBiquadFilter(), amp = ctx.createGain()
      low.frequency.value = hz(midi)
      upper.type = 'triangle'
      upper.frequency.value = hz(midi + 12)
      colour.gain.value = .22
      tone.frequency.value = 620
      const peak = velocity * .3
      amp.gain.setValueAtTime(0, t)
      amp.gain.linearRampToValueAtTime(peak, t + .014)
      amp.gain.setTargetAtTime(peak * .72, t + .014, .3)
      amp.gain.setTargetAtTime(0, t + length, .06)
      low.connect(tone)
      upper.connect(colour).connect(tone)
      tone.connect(amp).connect(out)
      low.start(t)
      upper.start(t)
      low.stop(t + length + .35)
      upper.stop(t + length + .35)
      engine.release(low, upper, colour, tone, amp)
    },

    /** A soft kick: a sine that drops in pitch, with no click. */
    kick(out: AudioNode, t: number, velocity: number) {
      if (!engine.claim(true)) return
      const body = ctx.createOscillator(), amp = ctx.createGain()
      body.frequency.setValueAtTime(112, t)
      body.frequency.exponentialRampToValueAtTime(50, t + .1)
      strike(amp.gain, t, velocity * .46, .004, .3)
      body.connect(amp).connect(out)
      body.start(t)
      body.stop(t + .32)
      engine.release(body, amp)
    },

    /** A rim click, or a brushed snare when `brushed` is set. Both are filtered noise. */
    snare(out: AudioNode, t: number, velocity: number, brushed: boolean) {
      if (!engine.claim(true)) return
      const length = brushed ? .2 : .1
      const source = engine.burst(t, length), band = ctx.createBiquadFilter(), amp = ctx.createGain()
      band.type = 'bandpass'
      band.frequency.value = brushed ? 3100 : 1750
      band.Q.value = brushed ? .7 : 1.3
      strike(amp.gain, t, velocity * (brushed ? .7 : .9), brushed ? .016 : .002, length)
      source.connect(band).connect(amp).connect(out)
      engine.release(source, band, amp)
    },

    /** A closed or open hi-hat. */
    hat(out: AudioNode, t: number, velocity: number, open: boolean) {
      if (!engine.claim()) return
      const length = open ? .26 : .045
      const source = engine.burst(t, length), high = ctx.createBiquadFilter(), amp = ctx.createGain()
      high.type = 'highpass'
      high.frequency.value = open ? 6200 : 7400
      strike(amp.gain, t, velocity * .4, .002, length)
      source.connect(high).connect(amp).connect(out)
      engine.release(source, high, amp)
    },

    /** One stroke of a shaker. The slow attack is the seeds travelling before they land. */
    shaker(out: AudioNode, t: number, velocity: number) {
      if (!engine.claim()) return
      const source = engine.burst(t, .09), band = ctx.createBiquadFilter(), amp = ctx.createGain()
      band.type = 'bandpass'
      band.frequency.value = 5200
      band.Q.value = 1.4
      strike(amp.gain, t, velocity * .4, .018, .09)
      source.connect(band).connect(amp).connect(out)
      engine.release(source, band, amp)
    },

    /** A hand drum: a low open tone in the middle of the skin, or a short high slap at the rim. */
    handDrum(out: AudioNode, t: number, velocity: number, slap: boolean) {
      if (!engine.claim(true)) return
      const skin = ctx.createOscillator(), amp = ctx.createGain()
      skin.type = 'triangle'
      skin.frequency.setValueAtTime(slap ? 370 : 150, t)
      skin.frequency.exponentialRampToValueAtTime(slap ? 300 : 92, t + .08)
      strike(amp.gain, t, velocity * (slap ? .2 : .4), .003, slap ? .09 : .26)
      skin.connect(amp).connect(out)
      skin.start(t)
      skin.stop(t + .3)
      engine.release(skin, amp)
    },

    /** A lead note on the clarinet samples, phrased with a soft attack and release. */
    lead(out: AudioNode, t: number, midi: number, length: number, velocity: number) {
      if (!engine.claim(true)) return
      const amp = ctx.createGain()
      let source: AudioScheduledSourceNode, level: number, held = length
      if (clarinet) {
        const nearest = CLARINET_NOTES.reduce((a, b) => Math.abs(midi - a) <= Math.abs(midi - b) ? a : b)
        const reed = ctx.createBufferSource(), rate = 2 ** ((midi - nearest) / 12)
        reed.buffer = clarinet
        reed.playbackRate.value = rate
        // A note cannot outlast its sample, which plays faster when it is pitched up.
        held = Math.min(length, (CLARINET_SLOT - .04) / rate - .13)
        reed.start(t, CLARINET_NOTES.indexOf(nearest) * CLARINET_SLOT + .01, CLARINET_SLOT - .03)
        reed.stop(t + held + .12)
        source = reed
        level = velocity
      } else {
        const reed = ctx.createOscillator()
        reed.setPeriodicWave(reedWave)
        reed.frequency.value = hz(midi)
        reed.start(t)
        reed.stop(t + held + .12)
        source = reed
        level = velocity * .17
      }
      amp.gain.setValueAtTime(0, t)
      amp.gain.linearRampToValueAtTime(level, t + .07)
      amp.gain.linearRampToValueAtTime(level * .82, t + Math.max(.08, held - .06))
      amp.gain.linearRampToValueAtTime(0, t + held + .1)
      source.connect(amp).connect(out)
      engine.release(source, amp)
    },

    /**
     * A four-voice pad that sounds for as long as the piece plays.
     *
     * Its oscillators never stop. `chord` retunes them at a bar line with a soft swell, so there are no note
     * objects to create or collect. `spread` is the detune in cents between the two oscillators of a voice.
     */
    pad(out: AudioNode, spread: number, cutoff: number) {
      const swell = ctx.createGain(), tone = ctx.createBiquadFilter()
      swell.gain.value = 0
      tone.frequency.value = cutoff
      tone.Q.value = .3
      tone.connect(swell).connect(out)
      const oscillators: OscillatorNode[] = [], nodes: AudioNode[] = [swell, tone]
      for (let voice = 0; voice < 4; voice++) {
        const side = ctx.createStereoPanner(), level = ctx.createGain()
        side.pan.value = (voice % 2 ? 1 : -1) * (.3 + spread * .03)
        level.gain.value = .034
        level.connect(side).connect(tone)
        nodes.push(side, level)
        for (const cents of [-spread, spread]) {
          const osc = ctx.createOscillator()
          osc.setPeriodicWave(padWave)
          osc.detune.value = cents
          osc.frequency.value = hz(57 + voice * 4)
          osc.connect(level)
          osc.start()
          oscillators.push(osc)
        }
      }
      return {
        chord(t: number, notes: readonly number[]) {
          const dip = Math.max(ctx.currentTime, t - .12)
          swell.gain.setTargetAtTime(.3, dip, .04)
          swell.gain.setTargetAtTime(1, t + .02, .4)
          oscillators.forEach((osc, i) => {
            osc.frequency.setTargetAtTime(hz(notes[(i >> 1) % notes.length]), t, .025)
          })
        },
        stop() {
          for (const osc of oscillators) {
            osc.stop()
            osc.disconnect()
          }
          for (const node of nodes) node.disconnect()
        },
      }
    },
  }
}
