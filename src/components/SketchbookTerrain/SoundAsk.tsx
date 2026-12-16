import { useCallback, useRef } from 'react'
import useDialogFocus from '../../hooks/useDialogFocus'
import { Pen } from './FieldArt'
import { chooseSound } from './soundChoice.ts'
import '../../styles/sketchbook-sound.css'

/**
 * The question a first-time visitor answers before anything else: whether the valley should make sound.
 *
 * Each answer is saved, so the question is asked once. Escape and a press outside the card both answer "no
 * sound". The answer is a press, which is what lets the soundscape start the audio.
 */
export default function SoundAsk({ onAnswer }: { onAnswer: () => void }) {
  const dialogRef = useRef<HTMLElement>(null)
  const answer = useCallback((nature: boolean, music: boolean) => {
    chooseSound(nature, music)
    onAnswer()
  }, [onAnswer])
  // Stable, because useDialogFocus restarts and moves focus again whenever its close handler changes.
  const decline = useCallback(() => answer(false, false), [answer])
  useDialogFocus(dialogRef, decline)

  return (
    <div className="sketch-modal sound-ask-shell">
      <button className="sound-ask-scrim" type="button" tabIndex={-1} aria-label="Continue without sound"
        onClick={decline} />
      <section ref={dialogRef} tabIndex={-1} className="sound-ask" role="dialog" aria-modal="true"
        aria-labelledby="sound-ask-title" aria-describedby="sound-ask-text">
        <h2 id="sound-ask-title">Shall I turn the sound on?</h2>
        <p id="sound-ask-text">The valley has wind, water, and birds, and I wrote a quiet tune to go with them.</p>
        <div className="sound-ask__answers">
          <button type="button" className="sketch-btn sketch-btn--active" onClick={() => answer(true, true)}>
            <Pen name="music"/> Nature and music
          </button>
          <button type="button" className="sketch-btn" onClick={() => answer(true, false)}>
            <Pen name="sound"/> Nature only
          </button>
          <button type="button" className="sketch-btn" onClick={decline}>No sound</button>
        </div>
        <p className="sound-ask__note">You can change this any time with the two buttons at the top.</p>
      </section>
    </div>
  )
}
