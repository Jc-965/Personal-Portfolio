import { storageGet, storageSet } from '../../utils/safeStorage.ts'
import { FIRST_RIDGE } from '../ridgeProfile.ts'

// The ridge's pitches from low to high: the D major scale from A2 to F♯5.
export const PITCHES = [
  'A2', 'B2', 'C♯3', 'D3', 'E3', 'F♯3', 'G3', 'A3', 'B3', 'C♯4', 'D4', 'E4', 'F♯4', 'G4', 'A4', 'B4', 'C♯5', 'D5', 'E5', 'F♯5',
]
export const MIDI = [45, 47, 49, 50, 52, 54, 55, 57, 59, 61, 62, 64, 66, 67, 69, 71, 73, 74, 76, 78]

interface Length {
  label: string
  /** Handwritten form for the beat buttons. A rest shows the same figure struck through. */
  mark: string
  beats: number
  rest?: boolean
}

// Every value a rhythm slot can take. A saved tune stores the index of each value, so add new ones at the end.
const LENGTHS: Length[] = [
  { label: 'One-beat rest', mark: '1', beats: 1, rest: true },
  { label: 'Half beat', mark: '½', beats: 1 / 2 },
  { label: 'One beat', mark: '1', beats: 1 },
  { label: 'One and a half beats', mark: '1½', beats: 3 / 2 },
  { label: 'Quarter beat', mark: '¼', beats: 1 / 4 },
  { label: 'Third of a beat', mark: '1/3', beats: 1 / 3 },
  { label: 'Two thirds of a beat', mark: '2/3', beats: 2 / 3 },
  { label: 'Three quarters of a beat', mark: '¾', beats: 3 / 4 },
  { label: 'Two beats', mark: '2', beats: 2 },
  { label: 'Three beats', mark: '3', beats: 3 },
  { label: 'Half-beat rest', mark: '½', beats: 1 / 2, rest: true },
  { label: 'Two-beat rest', mark: '2', beats: 2, rest: true },
]
export const RHYTHMS = LENGTHS.map(length => length.label)
export const MARKS = LENGTHS.map(length => length.mark)

/** The order a beat steps through: notes from shortest to longest, then rests from shortest to longest. */
export const RHYTHM_ORDER = [4, 5, 1, 6, 7, 2, 3, 8, 9, 10, 0, 11]

/** Return the rhythm value `by` steps along RHYTHM_ORDER from `beat`, wrapping at both ends. */
export function stepRhythm(beat: number, by: number) {
  const count = RHYTHM_ORDER.length
  return RHYTHM_ORDER[((RHYTHM_ORDER.indexOf(beat) + by) % count + count) % count]
}

/** Whether a rhythm slot is silent. */
export const isRest = (beat: number) => !!LENGTHS[beat]?.rest
/** Length of a rhythm slot in beats, whether it sounds or rests. */
export const beatsOf = (beat: number) => LENGTHS[beat]?.beats ?? 1
/** Seconds that a rhythm slot takes at a tempo, whether it sounds or rests. */
export const duration = (beat: number, tempo: number) => beatsOf(beat) * 60 / tempo

export type Score = { notes: number[]; rhythm: number[]; tempo: number }
export const INITIAL_SCORE: Score = { notes: FIRST_RIDGE, rhythm: [2, 1, 2, 3, 2, 1, 2, 3], tempo: 116 }

interface Pattern {
  name: string
  /** Rhythm values that repeat across the phrase. */
  cell: number[]
  /** Rhythm value for the final note, so that the phrase ends on a held note. */
  last?: number
}

/** Whole-phrase rhythms. The opening tune uses the syncopated one. */
export const PATTERNS: Pattern[] = [
  { name: 'Straight', cell: [2], last: 8 },
  { name: 'Swing', cell: [2, 6, 5], last: 8 },
  { name: 'Waltz', cell: [3, 1, 2], last: 9 },
  { name: 'Gallop', cell: [1, 4, 4], last: 2 },
  { name: 'Syncopated', cell: [2, 1, 2, 3] },
  { name: 'Long-short', cell: [3, 1], last: 8 },
  { name: 'Call and response', cell: [1, 1, 2, 0], last: 8 },
]

/** Return the rhythm that a pattern gives a phrase of `count` notes. */
export function fillPattern({ cell, last }: Pattern, count: number) {
  return Array.from({ length: count }, (_, i) => i === count - 1 && last !== undefined ? last : cell[i % cell.length])
}

/** Return the index of the pattern that produces this rhythm, or -1 when the rhythm was edited by hand. */
export function patternOf(rhythm: number[]) {
  return PATTERNS.findIndex(pattern => fillPattern(pattern, rhythm.length).every((beat, i) => beat === rhythm[i]))
}

// The saved form is one base-36 digit per note, then a slash and the tempo.
const KEY = 'sketchbook-rhythm'

export function readScore(notes: number[] | null): Score {
  if (!notes) return INITIAL_SCORE
  const [pattern, speed] = (storageGet(KEY) ?? '').split('/')
  return {
    notes,
    rhythm: notes.map((_, i) => {
      const beat = parseInt(pattern.charAt(i), 36)
      return beat < LENGTHS.length ? beat : INITIAL_SCORE.rhythm[i % 8]
    }),
    tempo: Number(speed) >= 80 && Number(speed) <= 144 ? Number(speed) : 116,
  }
}

export function saveRhythm(score: Score | null) {
  storageSet(KEY, score ? score.rhythm.map(beat => beat.toString(36)).join('') + '/' + score.tempo : '')
}
