import { storageGet, storageSet } from '../utils/safeStorage.ts'

const KEY = 'sketchbook-ridge'
/** The opening tune. A pitch is a step of the D major scale, counted from A2. */
export const FIRST_RIDGE = [5, 8, 7, 12, 10, 5, 7, 3]
/** The highest pitch, F♯5. The scale is listed in rhythm.ts. */
export const MAX_PITCH = 19
export const MIN_NOTES = 4
export const MAX_NOTES = 16

// An earlier ridge had five notes in each octave: A, B, D, E, and F♯. A tune saved on it keeps its pitches.
const fromFiveNotes = (step: number) => [0, 1, 3, 4, 5][step % 5] + 7 * Math.floor(step / 5)

// A saved tune is `v3:` and one base-36 digit per pitch. The two earlier formats counted steps of the five-note
// scale: eight digits from 0 to 7 that began two steps up, and `v2:` with one hex digit per pitch.
export function readRidge() {
  const raw = storageGet(KEY) ?? ''
  if (/^v3:[0-9a-j]{4,16}$/.test(raw)) return Array.from(raw.slice(3), n => parseInt(n, 36))
  if (/^[0-7]{8}$/.test(raw)) return Array.from(raw, n => fromFiveNotes(Number(n) + 2))
  return /^v2:[0-9a-e]{4,16}$/.test(raw) ? Array.from(raw.slice(3), n => fromFiveNotes(parseInt(n, 16))) : null
}

export function saveRidge(notes: number[] | null) {
  storageSet(KEY, notes ? 'v3:' + notes.map(n => n.toString(36)).join('') : '')
}

