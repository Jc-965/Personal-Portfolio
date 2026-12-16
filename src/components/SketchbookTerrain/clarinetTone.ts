/**
 * Signal processing for the Ridgeline clarinet. It turns the decoded recording into evenly loud, loopable
 * notes, and it generates the room response, the output ceiling and the reed tone used without the recording.
 * Nothing here touches Web Audio, so every function works on plain sample arrays.
 */

/** MIDI pitch of each recorded note, in the order the notes appear in the recording. */
export const SAMPLES = [50, 53, 58, 62, 65, 70, 74, 77]
/** Seconds of the recording that each note occupies. */
const SPAN = 1.5
/** RMS level that every prepared note is brought to. The loudest single note then peaks near -10 dBFS. */
export const LEVEL = .085
/** Seconds into a recorded note where its loop ends. The recorded fade-out begins shortly after. */
const LOOP_END = 1.28
/** Seconds into a recorded note where a loop may start, earliest first. An earlier start gives a longer loop. */
const LOOP_STARTS = [.45, .55, .65, .75, .85]
/** Seconds over which the end of the loop blends into the audio that leads up to its start. */
const LOOP_FADE = .08
/** Samples kept after the loop end, so that a player interpolating past the end reads the loop start. */
const GUARD = 8

export interface Voice {
  midi: number
  /** The leveled recording, from the moment the tone has formed to the end of its loop. */
  data: Float32Array<ArrayBuffer>
  /** Loop bounds in seconds from the start of `data`. */
  loopStart: number
  loopEnd: number
}

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))
const hertz = (midi: number) => 440 * 2 ** ((midi - 69) / 12)

/** Return the centered moving average of `values` over `width` entries. */
function smooth(values: Float64Array, width: number) {
  const sums = new Float64Array(values.length + 1)
  values.forEach((value, i) => { sums[i + 1] = sums[i] + value })
  const half = width >> 1
  return values.map((_, i) => {
    const from = Math.max(0, i - half), to = Math.min(values.length, i + half + 1)
    return (sums[to] - sums[from]) / (to - from)
  })
}

/**
 * Cut the recording into one voice per recorded note.
 *
 * Each voice is leveled to LEVEL over its whole length, so a short note is as loud as a long one, and it
 * carries a loop that holds the note for as long as the score asks. Throws when the recording is too short
 * to hold every note or when one of the notes is silent.
 */
export function prepareVoices(recording: Float32Array, sampleRate: number): Voice[] {
  const span = Math.round(SPAN * sampleRate)
  if (recording.length < span * (SAMPLES.length - .1)) throw new Error('Unexpected clarinet recording')

  // Follow the loudness of the recording in 2 ms frames, averaged over about 60 ms. The window spans several
  // periods of the lowest note, so the leveling gain changes far more slowly than the waveform.
  const hop = Math.max(1, Math.round(.002 * sampleRate))
  const power = new Float64Array(Math.floor(recording.length / hop))
  for (let frame = 0; frame < power.length; frame++) {
    let sum = 0
    for (let i = frame * hop; i < (frame + 1) * hop; i++) sum += recording[i] * recording[i]
    power[frame] = sum / hop
  }
  const loudness = smooth(smooth(power, 16), 16).map(Math.sqrt)

  return SAMPLES.map((midi, note) => {
    const from = note * span
    const frame = (seconds: number) => Math.min(loudness.length, Math.round((from + seconds * sampleRate) / hop))
    const steady = loudness.slice(frame(.4), frame(1.2)).sort()
    const sustained = steady[steady.length >> 1]
    if (!(sustained > 1e-4)) throw new Error('Silent clarinet note')

    // Divide the recording by its own loudness. The gain is capped at four times the sustained gain so that
    // the quiet breath before the tone is not raised to full level.
    const end = Math.min(recording.length - from, Math.round(LOOP_END * sampleRate))
    const flat = new Float32Array(end)
    for (let i = 0; i < end; i++) {
      const at = clamp((from + i + .5) / hop - .5, 0, loudness.length - 1)
      const low = Math.floor(at), high = Math.min(loudness.length - 1, low + 1)
      const level = loudness[low] + (loudness[high] - loudness[low]) * (at - low)
      flat[i] = recording[from + i] * LEVEL / Math.max(level, sustained / 4)
    }

    // Find the loop start whose lead-in best matches the lead-in to the loop end, searching a little more
    // than one period of the note so that the two waveforms can line up in phase. Take the earliest
    // candidate that matches well. A note whose tone drifts settles for a later start and a shorter loop.
    const fade = Math.round(LOOP_FADE * sampleRate)
    const period = sampleRate / hertz(midi)
    let reference = 0
    for (let j = 1; j <= fade; j += 2) reference += flat[end - j] * flat[end - j]
    let start = Math.round(LOOP_STARTS[0] * sampleRate), match = -1
    for (const seconds of LOOP_STARTS) {
      const earliest = Math.round(seconds * sampleRate)
      for (let at = earliest; at <= earliest + period * 1.1; at++) {
        let dot = 0, energy = 0
        for (let j = 1; j <= fade; j += 2) {
          dot += flat[end - j] * flat[at - j]
          energy += flat[at - j] * flat[at - j]
        }
        const score = dot / Math.sqrt(energy * reference)
        if (score > match) {
          match = score
          start = at
        }
      }
      if (match >= .96) break
    }

    // Blend the lead-in to the loop start over the end of the loop. Jumping from the loop end back to the
    // loop start then continues the same waveform.
    for (let j = 0; j < fade; j++) {
      const mix = (j + .5) / fade
      flat[end - fade + j] += (flat[start - fade + j] - flat[end - fade + j]) * mix
    }

    // Start where the tone has reached half of its sustained level. The envelope of each played note
    // shapes the attack from there.
    let head = frame(0)
    while (head < frame(.3) && loudness[head] < sustained / 2) head++
    const first = clamp(head * hop - from, 0, start - fade)
    const data = new Float32Array(end - first + GUARD)
    data.set(flat.subarray(first))
    data.set(flat.subarray(start, start + GUARD), end - first)
    return { midi, data, loopStart: (start - first) / sampleRate, loopEnd: (end - first) / sampleRate }
  })
}

/** Return the index of the recorded note closest to a pitch. */
export function nearestSample(midi: number) {
  return SAMPLES.reduce((best, sample, i) => Math.abs(midi - sample) < Math.abs(midi - SAMPLES[best]) ? i : best, 0)
}

// The ear is less sensitive to low frequencies. Two first-order high-pass filters with corners at 107.7 Hz and
// 737.9 Hz stay within 0.1 dB of the A-weighting curve for the clarinet's range.
const EAR = [107.7, 737.9]
const heard = (hz: number) => EAR.reduce((gain, corner) => gain * hz * hz / (hz * hz + corner * corner), 1)

/**
 * Return how loud the sustained part of a voice sounds when it is played at `rate`, as A-weighted power.
 * Playing a voice faster raises every frequency in it by the same ratio, which equals lowering the corners.
 */
export function voiceLoudness(voice: Voice, rate: number, sampleRate: number) {
  const [slow, fast] = EAR.map(corner => 1 / (1 + 2 * Math.PI * corner / rate / sampleRate))
  const from = Math.round(voice.loopStart * sampleRate)
  let input = 0, first = 0, second = 0, power = 0
  for (let i = 0; i < voice.data.length; i++) {
    const passed = slow * (first + voice.data[i] - input)
    second = fast * (second + passed - first)
    first = passed
    input = voice.data[i]
    if (i >= from) power += second * second
  }
  return power / (voice.data.length - from)
}

/**
 * Return a gain in decibels for each pitch that evens out how loud the pitches sound.
 * The correction covers 70 percent of each pitch's distance from the average and stays within 3 dB, which
 * leaves each register some of its own character.
 */
export function loudnessTrims(powers: number[]) {
  const levels = powers.map(power => 10 * Math.log10(power))
  const mean = levels.reduce((sum, level) => sum + level) / levels.length
  return levels.map(level => clamp((mean - level) * .7, -3, 3))
}

/** Sine partials of the reed tone that plays when the recording cannot load. Odd harmonics dominate, as in a clarinet. */
export const REED = [0, 1, .05, .4, .03, .2, .02, .1, .01, .05, 0, .02]

/** Return the A-weighted power of the reed tone at a fundamental frequency. */
export const reedLoudness = (hz: number) => REED.reduce((power, partial, n) => power + partial * partial * heard(hz * n), 0)

/** Return the RMS level of the reed tone after the browser scales its waveform to a peak of one. */
export function reedLevel() {
  let peak = 0
  for (let step = 0; step < 1024; step++) {
    const phase = step / 1024 * 2 * Math.PI
    peak = Math.max(peak, Math.abs(REED.reduce((sum, partial, n) => sum + partial * Math.sin(n * phase), 0)))
  }
  return Math.sqrt(REED.reduce((sum, partial) => sum + partial * partial / 2, 0)) / peak
}

/**
 * Generate the stereo impulse response of a small room: a noise tail that begins 20 ms after the direct
 * sound and falls by 60 dB in about 0.85 seconds while its high end fades first. The two channels use
 * different noise. Each channel carries unit energy, so the room returns a sustained note at about the
 * level it was sent.
 */
export function roomResponse(sampleRate: number) {
  let seed = 7
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 2 ** 31 - 1
  }
  return [0, 1].map(() => {
    const data = new Float32Array(Math.round(1.2 * sampleRate))
    const delay = Math.round(.02 * sampleRate)
    let tail = 0
    for (let i = delay; i < data.length; i++) {
      const time = (i - delay) / sampleRate
      const cutoff = 900 + 5600 * Math.exp(-time * 4.5)
      tail += (random() - tail) * (1 - Math.exp(-2 * Math.PI * cutoff / sampleRate))
      data[i] = tail * 10 ** (-3 * time) * Math.min(1, time / .015)
    }
    const energy = data.reduce((sum, value) => sum + value * value, 0)
    return data.map(value => value / Math.sqrt(energy))
  })
}

/**
 * Return a wave shaper curve that passes samples up to `knee` unchanged and bends louder ones toward
 * `ceiling`, which no output sample exceeds. The defaults leave everything below -6 dBFS untouched and
 * hold peaks under -3 dBFS.
 */
export function ceilingCurve(knee = .5, ceiling = .7) {
  return Float32Array.from({ length: 2049 }, (_, i) => {
    const input = i / 1024 - 1, size = Math.abs(input), room = ceiling - knee
    return size <= knee ? input : Math.sign(input) * (knee + room * Math.tanh((size - knee) / room))
  })
}
