import { MIDI, beatsOf, duration, isRest, type Score } from './rhythm.ts'

/** One sounding note of a phrase, with the shape a player would give it. */
export interface Tone {
  /** Position of the note in the score. */
  index: number
  /** Seconds from the start of the phrase to the start of the note. */
  start: number
  /** Seconds that the note's rhythm slot lasts. */
  slot: number
  /** Seconds that the envelope spans. It runs past the slot by the length of the release. */
  length: number
  /** Gain from 0 to about 1, sampled evenly over `length`. It ends at 0. */
  envelope: Float32Array<ArrayBuffer>
  /** Loudness of the note relative to a plain one, in decibels. */
  dynamic: number
  /** Whether the previous note runs into this one on the same breath. */
  slurred: boolean
}

export interface Phrase {
  /** Seconds from the start of the phrase to each slot, rests included. */
  starts: number[]
  /** Seconds that the slots take in total. */
  length: number
  tones: Tone[]
}

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))
/** Seconds between two points of an envelope. */
const STEP = .002

/**
 * Work out how a clarinet would play a score: when each note starts, how loud it is, and how it begins and ends.
 *
 * Dynamics follow the melody. Higher notes, longer notes and notes that land on a beat are a little
 * stronger, and the phrase as a whole swells toward its middle and eases off at the end. Neighbouring notes
 * of different pitch are slurred, so the first one fades under the start of the second. A repeated pitch
 * is separated by a short gap, and a note before a rest or at the end of the phrase tapers off.
 */
export function phrase({ notes, rhythm, tempo }: Score): Phrase {
  let time = 0, beat = 0
  const slots = notes.map((pitch, index) => {
    const entry = {
      index,
      midi: MIDI[pitch],
      start: time,
      slot: duration(rhythm[index], tempo),
      beats: beatsOf(rhythm[index]),
      onBeat: Math.abs(beat - Math.round(beat)) < 1e-6,
      sounds: !isRest(rhythm[index]),
    }
    time += entry.slot
    beat += entry.beats
    return entry
  })
  const sounding = slots.filter(slot => slot.sounds).map(slot => slot.midi)
  const low = Math.min(...sounding), high = Math.max(...sounding)

  const tones = slots.filter(slot => slot.sounds).map(({ index, midi, start, slot, beats, onBeat }): Tone => {
    const before = slots[index - 1], after = slots[index + 1]
    const contour = 2.4 * (midi - (low + high) / 2) / Math.max(7, high - low)
    const weight = clamp(.9 * Math.log2(beats), -.8, 1.2)
    const arc = 1.5 * Math.sin(Math.PI * ((start + slot / 2) / time) ** 1.2) - .9
    const dynamic = clamp(contour + weight + arc + (onBeat ? .5 : -.4), -3.5, 3)

    // A slurred note opens more gently than a tongued one. Fast notes keep a short attack so they stay distinct.
    const slurred = !!before?.sounds && before.midi !== midi
    const attack = Math.min(slurred ? .045 : .02, slot * .25)
    // `off` is where the release begins and `fade` is how long it lasts.
    let off = slot - Math.min(.04, slot * .15), fade = .26
    if (after?.sounds && after.midi !== midi) [off, fade] = [slot - .012, .07]
    else if (after?.sounds) [off, fade] = [slot - Math.min(.05, slot * .3), Math.min(.05, slot * .3)]
    else if (after) [off, fade] = [slot - Math.min(.06, slot * .2), .13]

    // A long note starts a little under its level, swells and settles back. A short one only decays slightly.
    const length = off + fade
    const swell = clamp((slot - .35) / .6, 0, 1)
    const points = Math.max(8, Math.ceil(length / STEP) + 1)
    const envelope = Float32Array.from({ length: points }, (_, point) => {
      const at = point / (points - 1) * length
      const rise = at < attack ? .5 - .5 * Math.cos(Math.PI * at / attack) : 1
      const fall = at < off ? 1 : .5 + .5 * Math.cos(Math.PI * Math.min(1, (at - off) / fade))
      const along = Math.min(1, at / off)
      return rise * fall * (1 - .12 * swell - .12 * along + .24 * swell * Math.sin(Math.PI * along))
    })
    envelope[points - 1] = 0
    return { index, start, slot, length, envelope, dynamic, slurred }
  })
  return { starts: slots.map(slot => slot.start), length: time, tones }
}
