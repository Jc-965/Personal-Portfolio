// The visitor's choice of sound: which of the two layers are on, and whether they have been asked yet.
//
// The choice outlasts the scene, which unmounts and remounts whenever the visitor changes worlds, so it is kept
// here for the page session and in storage for the next visit.
import { storageGet, storageSet } from '../../utils/safeStorage.ts'

export interface SoundChoice {
  nature: boolean
  music: boolean
}

// The stored value is 'nm', 'n', 'm', or 'off'. A missing key means the visitor has never been asked. An empty
// value is what earlier versions saved for both layers off, and it counts as an answer.
const KEY = 'sketchbook-sound'
const saved = storageGet(KEY)
const choice: SoundChoice = { nature: !!saved?.includes('n'), music: !!saved?.includes('m') }
let asked = saved !== null
const listeners = new Set<(choice: SoundChoice) => void>()

/** The current choice. */
export const soundChoice = (): Readonly<SoundChoice> => choice

/** Whether the visitor has answered the question or used the sound buttons, now or on an earlier visit. */
export const soundAsked = () => asked

/**
 * Save a choice and tell the soundscape.
 *
 * The listeners run before this returns. Called from a click or a key press, it lets the soundscape start its
 * audio context inside that gesture, which browsers require.
 */
export function chooseSound(nature: boolean, music: boolean) {
  choice.nature = nature
  choice.music = music
  asked = true
  storageSet(KEY, nature || music ? (nature ? 'n' : '') + (music ? 'm' : '') : 'off')
  for (const listener of listeners) listener(choice)
}

/** Call `listener` on every new choice. Returns a function that stops the calls. */
export function onSoundChoice(listener: (choice: SoundChoice) => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
