// The lofi piece as data: chords, progressions, drum and comping patterns, bass lines, melodies, and the form.
//
// The key is D major, so the visitor's D major pentatonic melody sits over every diatonic chord. Bars are 4/4 and
// are counted in sixteenth-note steps, 0 to 15. Pitches are MIDI note numbers and velocities run from 0 to 1.

export interface Chord {
  /** The bass note. */
  bass: number
  /** A four-note rootless voicing around middle C, written so neighbouring chords move by step. */
  notes: readonly number[]
  /** Pitch classes the lead may land on. */
  tones: readonly number[]
  /** True for a chord from outside D major, where every lead note is moved onto a chord tone. */
  colour?: boolean
}

export type ChordName = 'Dmaj9' | 'DoverFs' | 'D69' | 'Bm9' | 'Bm7' | 'Gmaj9' | 'Gmaj7' | 'Fsm7' | 'Em9' | 'A13sus'
  | 'A9sus' | 'A13' | 'E9' | 'Gm6' | 'Cmaj9'

export const CHORDS: Record<ChordName, Chord> = {
  Dmaj9: { bass: 38, notes: [54, 57, 61, 64], tones: [2, 6, 9, 1, 4] },
  // Dmaj9 over F sharp, a first inversion that lets the bass climb.
  DoverFs: { bass: 42, notes: [57, 61, 64, 66], tones: [2, 6, 9, 1, 4] },
  D69: { bass: 38, notes: [54, 57, 59, 64], tones: [2, 6, 9, 11, 4] },
  Bm9: { bass: 47, notes: [57, 61, 62, 66], tones: [11, 2, 6, 9, 1] },
  Bm7: { bass: 47, notes: [57, 59, 62, 66], tones: [11, 2, 6, 9] },
  Gmaj9: { bass: 43, notes: [54, 57, 59, 62], tones: [7, 11, 2, 6, 9] },
  Gmaj7: { bass: 43, notes: [54, 59, 62, 66], tones: [7, 11, 2, 6] },
  Fsm7: { bass: 42, notes: [57, 59, 61, 64], tones: [6, 9, 1, 4] },
  Em9: { bass: 40, notes: [55, 59, 62, 66], tones: [4, 7, 11, 2, 6] },
  A13sus: { bass: 45, notes: [55, 59, 62, 66], tones: [9, 7, 11, 2, 6] },
  A9sus: { bass: 45, notes: [55, 59, 62, 64], tones: [9, 7, 11, 2, 4] },
  A13: { bass: 45, notes: [55, 59, 61, 66], tones: [9, 1, 7, 11, 6] },
  // Secondary dominant, the five of five. Its G sharp leans into the A chord that follows.
  E9: { bass: 40, notes: [56, 59, 62, 66], tones: [4, 8, 11, 2, 6], colour: true },
  // Borrowed from D minor: the minor four chord, a brief shadow before the return home.
  Gm6: { bass: 43, notes: [58, 62, 64, 67], tones: [7, 10, 2, 4], colour: true },
  // Borrowed flat seven, which opens the breakdown out like a wide view.
  Cmaj9: { bass: 36, notes: [52, 55, 59, 62], tones: [0, 4, 7, 11, 2], colour: true },
}

/** One or two chords per bar. A second chord arrives on beat three. */
export type Bar = readonly [ChordName] | readonly [ChordName, ChordName]

export type ProgressionName = 'intro' | 'a' | 'b' | 'drift' | 'outro'

export const PROGRESSIONS: Record<ProgressionName, readonly Bar[]> = {
  intro: [['Dmaj9'], ['Gmaj9'], ['Dmaj9'], ['A13sus']],
  // One, six, four, five, then the same journey with a climbing bass and a two-five back home.
  a: [['Dmaj9'], ['Bm9'], ['Gmaj9'], ['A13sus'], ['DoverFs'], ['Bm9'], ['Em9'], ['A9sus', 'A13']],
  // Starts on the four chord, passes the secondary dominant, and falls through the borrowed minor four.
  b: [['Gmaj9'], ['Fsm7'], ['Bm9'], ['E9'], ['Gmaj7'], ['Gm6'], ['Fsm7', 'Bm7'], ['A9sus']],
  // The breakdown drifts between home and the borrowed flat seven.
  drift: [['Dmaj9'], ['Cmaj9'], ['Bm9'], ['Gm6'], ['Dmaj9'], ['Cmaj9'], ['Gmaj9'], ['A13sus']],
  outro: [['Gmaj9'], ['Gm6'], ['D69'], ['D69']],
}

/** The chord that sounds at a step of a bar. */
export const chordAt = (bar: Bar, step: number): Chord => CHORDS[step >= 8 && bar[1] || bar[0]]

// Drum patterns. Each array holds the velocity of the sixteen steps of a bar, and 0 is silence.
type Steps = readonly number[]
export interface DrumPattern { kick: Steps; snare: Steps; hat: Steps }

export type DrumName = 'light' | 'full' | 'push'

export const DRUMS: Record<DrumName, DrumPattern> = {
  light: {
    kick: [.9, 0, 0, 0, 0, 0, 0, 0, 0, 0, .6, 0, 0, 0, 0, 0],
    snare: [0, 0, 0, 0, .7, 0, 0, 0, 0, 0, 0, 0, .7, 0, 0, 0],
    hat: [0, 0, .5, 0, 0, 0, .5, 0, 0, 0, .5, 0, 0, 0, .5, 0],
  },
  full: {
    kick: [1, 0, 0, 0, 0, 0, 0, .45, 0, 0, .8, 0, 0, 0, 0, 0],
    snare: [0, 0, 0, 0, .9, 0, 0, 0, 0, .2, 0, 0, .9, 0, 0, 0],
    hat: [.6, 0, .4, 0, .6, 0, .4, .25, .6, 0, .4, 0, .6, 0, .4, 0],
  },
  // The same groove with the kick pushed a sixteenth and a ghost note before beat three.
  push: {
    kick: [1, 0, 0, 0, 0, 0, .5, 0, 0, 0, .8, 0, 0, .4, 0, 0],
    snare: [0, 0, 0, 0, .9, 0, 0, .2, 0, 0, 0, 0, .9, 0, 0, 0],
    hat: [.6, 0, .4, 0, .6, .2, .4, 0, .6, 0, .4, 0, .6, 0, .4, .25],
  },
}

/** Fills for the last bar of a section. The hats thin out, and `open` is the step of an open hat. */
export const FILLS: readonly (DrumPattern & { open: number })[] = [
  {
    kick: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, .8, 0, 0, 0, 0, 0],
    snare: [0, 0, 0, 0, .9, 0, 0, 0, 0, 0, .3, 0, .7, .35, .55, .8],
    hat: [.6, 0, .4, 0, .6, 0, .4, 0, .6, 0, 0, 0, 0, 0, 0, 0],
    open: 10,
  },
  {
    kick: [1, 0, 0, 0, 0, 0, 0, .5, 0, 0, .8, 0, 0, 0, .6, 0],
    snare: [0, 0, 0, 0, .9, 0, 0, 0, 0, 0, 0, .3, .9, 0, .5, .5],
    hat: [.6, 0, .4, 0, .6, 0, .4, 0, .6, 0, .4, 0, 0, 0, 0, 0],
    open: 13,
  },
  {
    kick: [1, 0, 0, 0, 0, 0, .5, 0, 0, 0, .7, 0, 0, 0, 0, .5],
    snare: [0, 0, 0, 0, .9, 0, .25, 0, .3, 0, .4, 0, .9, 0, 0, .6],
    hat: [.6, 0, .4, 0, 0, 0, .4, 0, 0, 0, 0, 0, 0, 0, .4, 0],
    open: 14,
  },
]

export const SHAKER: Steps = [.55, .2, .35, .2, .5, .2, .35, .25, .55, .2, .35, .2, .5, .2, .4, .25]
/** Ghost slaps that turn the kick and snare into a hand-drum groove in the desert. */
export const HAND_GHOSTS: Steps = [0, 0, 0, .3, 0, 0, .35, 0, 0, 0, 0, .3, 0, 0, .3, .2]

/** A chord hit: step, length in steps, velocity. `ahead` plays the next bar's chord early, as an anticipation. */
export interface CompHit { step: number; steps: number; velocity: number; ahead?: boolean }

export type CompName = 'sparse' | 'a' | 'b' | 'c'

export const COMPS: Record<CompName, readonly CompHit[]> = {
  sparse: [{ step: 0, steps: 14, velocity: .7 }],
  a: [{ step: 0, steps: 6, velocity: .8 }, { step: 7, steps: 2, velocity: .45 }, { step: 10, steps: 5, velocity: .62 }],
  b: [{ step: 0, steps: 7, velocity: .8 }, { step: 10, steps: 3, velocity: .55 },
    { step: 14, steps: 2, velocity: .5, ahead: true }],
  c: [{ step: 0, steps: 3, velocity: .7 }, { step: 3, steps: 4, velocity: .5 }, { step: 8, steps: 6, velocity: .7 },
    { step: 14, steps: 2, velocity: .45, ahead: true }],
}

/** Fingerpicking orders for the plucked strings: which note of the voicing sounds on each eighth note. */
export const ARPEGGIOS: readonly (readonly number[])[] = [
  [0, 2, 1, 3, 2, 3, 1, 2],
  [0, 1, 2, 3, 2, 1, 3, 2],
  [0, 3, 2, 1, 0, 2, 3, 1],
]

/** A bass note: step, length in steps, semitones above the chord's bass note or `next` to walk into the next chord. */
export interface BassHit { step: number; steps: number; interval: number | 'next'; velocity: number }

export type BassName = 'long' | 'a' | 'b'

export const BASS_LINES: Record<BassName, readonly BassHit[]> = {
  long: [{ step: 0, steps: 12, interval: 0, velocity: .8 }],
  a: [{ step: 0, steps: 5, interval: 0, velocity: .9 }, { step: 7, steps: 2, interval: 0, velocity: .55 },
    { step: 10, steps: 4, interval: 7, velocity: .7 }, { step: 14, steps: 2, interval: 'next', velocity: .6 }],
  b: [{ step: 0, steps: 6, interval: 0, velocity: .9 }, { step: 8, steps: 3, interval: 12, velocity: .6 },
    { step: 11, steps: 2, interval: 7, velocity: .55 }, { step: 14, steps: 2, interval: 'next', velocity: .6 }],
}

/** A melody note: bar of the section, step, pitch, length in steps. */
export type MelodyNote = readonly [bar: number, step: number, midi: number, steps: number]

export type MelodyName = 'a' | 'b'

export const MELODIES: Record<MelodyName, readonly MelodyNote[]> = {
  // An unhurried tune that climbs from the third to the fifth, answers itself, and settles on the dominant.
  a: [
    [0, 4, 66, 3], [0, 8, 69, 2], [0, 10, 71, 2], [0, 12, 69, 4],
    [1, 0, 66, 6], [1, 8, 62, 3], [1, 12, 64, 2], [1, 14, 66, 2],
    [2, 0, 69, 5], [2, 6, 71, 2], [2, 8, 74, 6],
    [3, 0, 71, 4], [3, 6, 69, 2], [3, 8, 66, 6],
    [4, 2, 69, 2], [4, 4, 74, 4], [4, 8, 73, 3], [4, 12, 69, 4],
    [5, 0, 71, 3], [5, 4, 69, 2], [5, 6, 66, 6], [5, 14, 64, 2],
    [6, 0, 67, 4], [6, 4, 66, 2], [6, 8, 64, 3], [6, 12, 62, 2], [6, 14, 64, 2],
    [7, 0, 64, 8],
  ],
  // The bridge sits higher. It names the G sharp of the secondary dominant and the B flat of the borrowed chord.
  b: [
    [0, 0, 71, 6], [0, 8, 69, 2], [0, 10, 71, 2], [0, 12, 74, 4],
    [1, 0, 73, 6], [1, 8, 69, 4], [1, 12, 64, 4],
    [2, 2, 66, 2], [2, 4, 69, 2], [2, 6, 71, 2], [2, 8, 74, 6],
    [3, 0, 74, 3], [3, 4, 71, 4], [3, 8, 68, 6],
    [4, 0, 69, 2], [4, 2, 71, 6], [4, 10, 74, 2], [4, 12, 71, 4],
    [5, 0, 70, 6], [5, 8, 67, 3], [5, 12, 64, 4],
    [6, 0, 69, 4], [6, 4, 66, 4], [6, 8, 66, 2], [6, 10, 62, 4],
    [7, 0, 64, 10],
  ],
}

/** Rhythm cells for the sparkles: the steps of a bar where a high note may fall. */
export const SPARKLE_CELLS: readonly (readonly number[])[] = [
  [2, 5, 8], [6, 9], [10, 12, 14], [3, 6, 11, 14], [12], [0, 7],
]

/** What the lead does in a section: rest, play a written melody, or quote the visitor's ridge melody. */
export type LeadPlan = 'rest' | MelodyName | 'ridge' | 'ridgeEcho'

export interface Section {
  name: string
  progression: ProgressionName
  /** Level of each layer in this section, 0 to 1. */
  keys: number
  pad: number
  bass: number
  drums: number
  lead: number
  /** Chance per bar that a sparkle figure plays. */
  sparkle: number
  comp: CompName
  bassLine: BassName
  groove: DrumName
  leadPlan: LeadPlan
  /** Whether the last bar ends with a drum fill. */
  fill: boolean
}

// Intro, A, A with the tune, bridge, A with the visitor's melody, breakdown, bridge, A, outro.
export const FORM: readonly Section[] = [
  { name: 'intro', progression: 'intro', keys: .8, pad: 1, bass: 0, drums: 0, lead: 0, sparkle: .5,
    comp: 'sparse', bassLine: 'long', groove: 'light', leadPlan: 'rest', fill: true },
  { name: 'A', progression: 'a', keys: 1, pad: .8, bass: .9, drums: .8, lead: 0, sparkle: .3,
    comp: 'a', bassLine: 'long', groove: 'light', leadPlan: 'rest', fill: true },
  { name: 'A tune', progression: 'a', keys: .9, pad: .8, bass: 1, drums: 1, lead: 1, sparkle: .15,
    comp: 'b', bassLine: 'a', groove: 'full', leadPlan: 'a', fill: true },
  { name: 'bridge', progression: 'b', keys: 1, pad: .9, bass: 1, drums: 1, lead: 1, sparkle: .2,
    comp: 'c', bassLine: 'b', groove: 'push', leadPlan: 'b', fill: true },
  { name: 'A ridge', progression: 'a', keys: .9, pad: .8, bass: 1, drums: 1, lead: 1, sparkle: .2,
    comp: 'a', bassLine: 'a', groove: 'full', leadPlan: 'ridge', fill: true },
  { name: 'breakdown', progression: 'drift', keys: .6, pad: 1, bass: .6, drums: 0, lead: .8, sparkle: .75,
    comp: 'sparse', bassLine: 'long', groove: 'light', leadPlan: 'ridgeEcho', fill: true },
  { name: 'bridge return', progression: 'b', keys: 1, pad: .9, bass: 1, drums: 1, lead: .9, sparkle: .25,
    comp: 'b', bassLine: 'b', groove: 'push', leadPlan: 'b', fill: true },
  { name: 'A last', progression: 'a', keys: 1, pad: .8, bass: 1, drums: 1, lead: 1, sparkle: .3,
    comp: 'c', bassLine: 'a', groove: 'full', leadPlan: 'a', fill: false },
  { name: 'outro', progression: 'outro', keys: .8, pad: 1, bass: .7, drums: .5, lead: 0, sparkle: .6,
    comp: 'sparse', bassLine: 'long', groove: 'light', leadPlan: 'rest', fill: false },
]
/** After the outro the piece returns to this section, so the intro is heard once. */
export const LOOP_FROM = 1

/** How each world colours the piece. Kind 0 is Cedar Lake, 1 is Copper Bend, 2 is Glacier Pass. */
export const BIOME_SOUND = [
  // Warm electric piano and clarinet.
  { tempo: 80, swing: .22, keys: 'epiano', sparkle: 'bell', hands: false, brushed: false, padSpread: 6, padLevel: 1,
    shakerFloor: 0 },
  // Plucked nylon strings, a shaker that never quite stops, and hand drums.
  { tempo: 82, swing: .12, keys: 'pluck', sparkle: 'pluck', hands: true, brushed: false, padSpread: 5, padLevel: .7,
    shakerFloor: .45 },
  // Glassy bells over a wider pad, a little slower, with a brushed snare.
  { tempo: 75, swing: .18, keys: 'glass', sparkle: 'glass', hands: false, brushed: true, padSpread: 11, padLevel: 1.25,
    shakerFloor: 0 },
] as const

const D_MAJOR = [2, 4, 6, 7, 9, 11, 1]

/** The scale step below a bass note, which the bass plays just before it to walk into the next chord. */
export function approach(target: number) {
  return D_MAJOR.includes((target - 2 + 120) % 12) ? target - 2 : target - 1
}

/** Move a pitch to the nearest tone of a chord, preferring the lower one when two are equally close. */
export function toChordTone(midi: number, chord: Chord) {
  for (let shift = 0; shift <= 6; shift++) {
    if (chord.tones.includes((midi - shift + 120) % 12)) return midi - shift
    if (chord.tones.includes((midi + shift) % 12)) return midi + shift
  }
  return midi
}
