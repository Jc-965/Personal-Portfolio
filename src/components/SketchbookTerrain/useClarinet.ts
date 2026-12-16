import { useCallback, useEffect, useRef, useState } from 'react'

import {
  LEVEL, REED, SAMPLES, ceilingCurve, loudnessTrims, nearestSample, prepareVoices, reedLevel, reedLoudness,
  roomResponse, voiceLoudness,
} from './clarinetTone'
import { phrase } from './phrasing'
import { MIDI, type Score } from './rhythm'

/** How one pitch of the instrument sounds. */
interface Timbre {
  /** Gain that brings the pitch to the same loudness as the others. */
  gain: number
  /** High-shelf gain in decibels that keeps the pitch from sounding darker or harsher than its neighbours. */
  tilt: number
  /** Create a source that starts at `when`, and return it with the parameter that sets its pitch. */
  sound(when: number): { node: AudioScheduledSourceNode; pitch: AudioParam }
}

interface Instrument {
  context: AudioContext
  /** Every note connects here. The bus adds the EQ, the room and the output protection. */
  bus: AudioNode
  /** One timbre per pitch, or null when the recording could not be loaded. */
  sampled: Promise<Timbre[] | null>
  reeds?: Timbre[]
  /** Timer that suspends the context once the last note and its reverb have ended. */
  idle?: number
}

/** Reverb sent back into the mix, as a share of the direct sound. */
const ROOM = .16
/** Output trim in dB, after the limiter and the ceiling. It brings the solo from -19 LUFS to about -26 LUFS. */
const OUTPUT_DB = -7
/** Vibrato rate in hertz and its full depth as a ratio of the pitch, about 6 cents either way. */
const VIBRATO = { rate: 5.2, depth: 2 ** (6 / 1200) - 1 }
const hertz = (midi: number) => 440 * 2 ** ((midi - 69) / 12)

/** Load the recording, eight sustained VSCO CE notes of 1.5 seconds each, and prepare one timbre per pitch. */
async function loadSamples(context: AudioContext): Promise<Timbre[]> {
  const response = await fetch('/sounds/clarinet.mp3?v=2')
  if (!response.ok) throw new Error('Clarinet samples unavailable')
  const recording = await context.decodeAudioData(await response.arrayBuffer())
  const voices = prepareVoices(recording.getChannelData(0), recording.sampleRate)
  const buffers = voices.map(voice => {
    const buffer = context.createBuffer(1, voice.data.length, recording.sampleRate)
    buffer.getChannelData(0).set(voice.data)
    return buffer
  })
  const picks = MIDI.map(midi => {
    const sample = nearestSample(midi)
    return { sample, rate: 2 ** ((midi - SAMPLES[sample]) / 12) }
  })
  const trims = loudnessTrims(picks.map(({ sample, rate }) => voiceLoudness(voices[sample], rate, recording.sampleRate)))
  return picks.map(({ sample, rate }, i) => ({
    gain: 10 ** (trims[i] / 20),
    // A sample played well below its pitch sounds darker. Lift its upper partials to compensate.
    tilt: Math.max(0, SAMPLES[sample] - MIDI[i] - 1) * .7,
    sound(when) {
      const node = context.createBufferSource()
      node.buffer = buffers[sample]
      node.loop = true
      node.loopStart = voices[sample].loopStart
      node.loopEnd = voices[sample].loopEnd
      node.playbackRate.value = rate
      node.start(when)
      return { node, pitch: node.playbackRate }
    },
  }))
}

/** Build the timbres for when the recording cannot load or decode: a reed-like wave at the level of the samples. */
function makeReeds(context: AudioContext): Timbre[] {
  const wave = context.createPeriodicWave(new Float32Array(REED.length), new Float32Array(REED))
  const trims = loudnessTrims(MIDI.map(midi => reedLoudness(hertz(midi))))
  return MIDI.map((midi, i) => ({
    gain: LEVEL / reedLevel() * 10 ** (trims[i] / 20),
    // One waveform at every pitch turns buzzy as it climbs, so the high notes lose some of their upper partials.
    tilt: (57 - midi) * .25,
    sound(when) {
      const node = context.createOscillator()
      node.setPeriodicWave(wave)
      node.frequency.value = hertz(midi)
      node.start(when)
      return { node, pitch: node.frequency }
    },
  }))
}

/** Build the chain that every note passes through on its way to the speakers, and return its input. */
function makeBus(context: AudioContext) {
  const filter = (type: BiquadFilterType, frequency: number, gain = 0, Q = 1) => {
    const node = context.createBiquadFilter()
    node.type = type
    node.frequency.value = frequency
    node.gain.value = gain
    node.Q.value = Q
    return node
  }
  // Remove rumble, thin the low end that booms, and soften the edge and hiss at the top. For a high-pass
  // filter Q is a resonance in decibels, and -3 gives a flat passband.
  const bus = context.createGain()
  const tone = bus
    .connect(filter('highpass', 80, 0, -3))
    .connect(filter('lowshelf', 220, -2))
    .connect(filter('peaking', 2800, -2, .8))
    .connect(filter('highshelf', 6000, -3))

  // The limiter acts only when overlapping notes add up, because a single note peaks below its threshold.
  // A Web Audio compressor adds make-up gain of 0.6 times its reduction at full scale, which the trim removes.
  const limiter = context.createDynamicsCompressor()
  const threshold = -9, ratio = 8
  limiter.threshold.value = threshold
  limiter.knee.value = 0
  limiter.ratio.value = ratio
  limiter.attack.value = .004
  limiter.release.value = .16
  const trim = context.createGain()
  trim.gain.value = 10 ** (.6 * threshold * (1 - 1 / ratio) / 20)
  const ceiling = context.createWaveShaper()
  ceiling.curve = ceilingCurve()
  // The solo sits a few LU above the world's ambient mix, so starting a tune is not a jump in volume.
  const output = context.createGain()
  output.gain.value = 10 ** (OUTPUT_DB / 20)
  tone.connect(limiter).connect(trim).connect(ceiling).connect(output).connect(context.destination)

  // A short room around the dry sound. The send is high-passed so the tail does not thicken the low mids.
  const room = context.createConvolver()
  const response = roomResponse(context.sampleRate)
  const impulse = context.createBuffer(2, response[0].length, context.sampleRate)
  response.forEach((channel, i) => impulse.getChannelData(i).set(channel))
  room.normalize = false
  room.buffer = impulse
  const send = context.createGain()
  send.gain.value = ROOM
  tone.connect(send).connect(filter('highpass', 320, 0, -3)).connect(room).connect(limiter)
  return bus
}

export default function useClarinet(paused: boolean) {
  const instrument = useRef<Instrument | null>(null)
  const performanceRef = useRef<AbortController | null>(null)
  const [playing, setPlaying] = useState(false)
  const [active, setActive] = useState(-1)
  const [error, setError] = useState(false)

  const stop = useCallback(() => {
    const current = instrument.current
    if (performanceRef.current && current) {
      // Let the reverb ring out, then stop the audio clock until the next phrase.
      window.clearTimeout(current.idle)
      current.idle = window.setTimeout(() => void current.context.suspend().catch(() => {}), 2500)
    }
    performanceRef.current?.abort()
    performanceRef.current = null
    setPlaying(false)
    setActive(-1)
  }, [])

  useEffect(() => {
    if (paused) stop()
  }, [paused, stop])

  useEffect(() => {
    const hide = () => { if (document.hidden) stop() }
    document.addEventListener('visibilitychange', hide)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      performanceRef.current?.abort()
      const closing = instrument.current
      instrument.current = null
      if (!closing) return
      window.clearTimeout(closing.idle)
      // Closing cuts the sound off at once, so wait for the fade that the abort started.
      window.setTimeout(() => void closing.context.close(), 150)
    }
  }, [stop])

  const play = async (score: Score) => {
    stop()
    const run = new AbortController()
    performanceRef.current = run
    setPlaying(true)
    setError(false)
    try {
      if (!instrument.current) {
        const context = new AudioContext()
        try {
          instrument.current = { context, bus: makeBus(context), sampled: loadSamples(context).catch(() => null) }
        } catch (failure) {
          void context.close()
          throw failure
        }
      }
      const current = instrument.current
      const { context, bus } = current
      window.clearTimeout(current.idle)
      await context.resume()
      const timbres = await current.sampled ?? (current.reeds ??= makeReeds(context))
      if (run.signal.aborted) return

      // Schedule the entire phrase on the audio clock. Frames only animate the mountains.
      const { starts, length, tones } = phrase(score)
      const origin = context.currentTime + .06
      const output = context.createGain()
      output.connect(bus)
      const vibrato = context.createOscillator()
      vibrato.frequency.value = VIBRATO.rate
      vibrato.start(origin)
      const sources: AudioScheduledSourceNode[] = [vibrato]
      let end = origin + length
      for (const tone of tones) {
        const timbre = timbres[score.notes[tone.index]]
        const start = origin + tone.start
        const { node, pitch } = timbre.sound(start)
        sources.push(node)
        end = Math.max(end, start + tone.length)

        // The upper partials of a reed arrive just after the fundamental. A tongued note opens from a
        // darker tone than a slurred one, and a louder note settles brighter than a soft one.
        const shelf = context.createBiquadFilter()
        shelf.type = 'highshelf'
        shelf.frequency.value = 1800
        const bright = timbre.tilt + tone.dynamic * .8
        shelf.gain.setValueAtTime(bright - (tone.slurred ? 5 : 11), start)
        shelf.gain.linearRampToValueAtTime(bright, start + Math.min(.07, tone.slot * .4))

        // The whole envelope is one curve, so no later automation event can cut into it.
        const gain = timbre.gain * 10 ** (tone.dynamic / 20)
        const envelope = context.createGain()
        envelope.gain.value = 0
        envelope.gain.setValueCurveAtTime(tone.envelope.map(value => value * gain), start, tone.length)
        node.connect(shelf).connect(envelope).connect(output)
        node.stop(start + tone.length)

        // Vibrato fades in on notes long enough to settle, and it deepens with their length.
        if (tone.slot > .5) {
          const depth = context.createGain()
          depth.gain.value = 0
          depth.gain.setValueAtTime(0, start + .22)
          depth.gain.linearRampToValueAtTime(pitch.value * VIBRATO.depth * Math.min(1, tone.slot - .2), start + .62)
          vibrato.connect(depth).connect(pitch)
        }
      }
      vibrato.stop(end)

      // Stopping fades the phrase as a whole. Notes that have not started yet stay silent behind the closed gain.
      run.signal.addEventListener('abort', () => {
        const now = context.currentTime
        output.gain.setTargetAtTime(0, now, .015)
        for (const source of sources) source.stop(now + .12)
      })

      let next = 0
      const highlight = () => {
        if (run.signal.aborted) return
        // The clock runs ahead of the speakers by the output latency, where the browser reports it.
        const heard = context.currentTime - Math.min(.3, context.outputLatency || 0)
        if (heard >= end + .05) return stop()
        while (next < starts.length && origin + starts[next] <= heard) setActive(next++)
        requestAnimationFrame(highlight)
      }
      highlight()
    } catch {
      if (!run.signal.aborted) {
        stop()
        setError(true)
      }
    }
  }
  return { active, playing, play, stop, error }
}
