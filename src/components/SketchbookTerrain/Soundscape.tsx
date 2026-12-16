import { useEffect, useRef, useState, type RefObject } from 'react'
import type { Camera, Group } from 'three'
import { Pen } from './FieldArt'
import { createSession, type Session } from './audio/session'
import type { Listener } from './audio/ambience'
import type { TerrainHeightSampler } from './sketchbookCamera'
import { chooseSound, onSoundChoice, soundChoice } from './soundChoice'

interface Props {
  /** The listener: sounds are panned and faded from this camera's position and orientation. */
  camera: RefObject<Camera | null>
  /** One child per animal, with `name`, `position`, and `userData.action`. */
  animals: RefObject<Group | null>
  sample: TerrainHeightSampler
  paused: boolean
  hidden: boolean
}

// A browser lets audio start only after the visitor has pressed something on the page.
let unlocked = false
const PRESSES = ['pointerdown', 'pointerup', 'keydown'] as const

/** Start a session. A browser without Web Audio gets none, and the buttons then only remember the choice. */
function startSession(listener: Listener) {
  try {
    return createSession(listener)
  } catch {
    return null
  }
}

export default function Soundscape({ camera, animals, sample, paused, hidden }: Props) {
  const [nature, setNature] = useState(soundChoice().nature)
  const [music, setMusic] = useState(soundChoice().music)
  const sound = useRef<Session | null>(null)
  const listener = useRef<Listener>({ camera, animals, sample })
  const pausedNow = useRef(paused)

  useEffect(() => {
    listener.current.sample = sample
    pausedNow.current = paused
  }, [sample, paused])

  // A new choice comes from one of the two buttons here or from the first-visit question. Both are presses, so
  // the session starts inside the press. Safari needs that.
  useEffect(() => onSoundChoice(choice => {
    unlocked = true
    if (choice.nature || choice.music) sound.current ??= startSession(listener.current)
    sound.current?.update(choice.nature, choice.music, pausedNow.current)
    setNature(choice.nature)
    setMusic(choice.music)
  }), [])

  useEffect(() => {
    const wanted = nature || music
    const sync = () => {
      // The press that opened the sketchbook counts, so a saved choice is heard as soon as the world appears.
      // Where the browser still keeps the context suspended, the next press below resumes it.
      unlocked ||= !!navigator.userActivation?.hasBeenActive
      if (wanted && unlocked && !paused) sound.current ??= startSession(listener.current)
      sound.current?.update(nature, music, paused)
    }
    sync()
    document.addEventListener('visibilitychange', sync)
    // With a saved choice and no press yet, the buttons show as on and the sound starts on the first press. The
    // same listeners recover a context that the browser kept suspended after a change of world.
    const press = () => {
      if (!wanted || paused || sound.current?.running) return
      unlocked = true
      sync()
    }
    for (const type of PRESSES) window.addEventListener(type, press, true)
    return () => {
      document.removeEventListener('visibilitychange', sync)
      for (const type of PRESSES) window.removeEventListener(type, press, true)
    }
  }, [nature, music, paused])

  useEffect(() => () => {
    sound.current?.close()
    sound.current = null
  }, [])

  return (
    <div className="sketch-ui-surface sketch-sounds" hidden={hidden} role="group" aria-label="Sound">
      <button className="sketch-btn" title="Nature sounds" aria-label="Nature sounds" aria-pressed={nature}
        onClick={() => chooseSound(!nature, music)}><Pen name="sound"/></button>
      <button className="sketch-btn" title="Background music" aria-label="Background music" aria-pressed={music}
        onClick={() => chooseSound(nature, !music)}><Pen name="music"/></button>
    </div>
  )
}
