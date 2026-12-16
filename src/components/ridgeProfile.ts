import { storageGet, storageSet } from '../utils/safeStorage.ts'

const KEY = 'sketchbook-ridge'
export const FIRST_RIDGE = [4, 6, 5, 9, 7, 4, 5, 2]
export const MAX_PITCH = 14
export const MIN_NOTES = 4
export const MAX_NOTES = 16

// One hex digit per pitch. Keep earlier eight-note tunes at their original concert pitch.
export function readRidge() {
  const raw = storageGet(KEY) ?? ''
  if (/^[0-7]{8}$/.test(raw)) return Array.from(raw, n => Number(n) + 2)
  return /^v2:[0-9a-e]{4,16}$/.test(raw) ? Array.from(raw.slice(3), n => parseInt(n, 16)) : null
}

export function saveRidge(notes: number[] | null) {
  storageSet(KEY, notes ? 'v2:' + notes.map(n => n.toString(16)).join('') : '')
}

