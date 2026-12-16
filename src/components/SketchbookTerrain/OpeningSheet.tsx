import OpeningStudy from './OpeningStudy'
import { Pen } from './FieldArt'

/** The opening sheet: the pencil study with the title written under it. */
export function OpeningSheet({ drawing }: { drawing: boolean }) {
  return (
    <div className="sketchbook-overlay__paper" data-drawing={drawing || undefined} aria-hidden="true">
      <OpeningStudy/>
      <div className="sketchbook-landscape">
        <span>Jesse’s sketchbook</span>
        <svg viewBox="0 0 220 12"><path pathLength="1" d="M3 9Q63 1 215 6L107 10" /></svg>
      </div>
    </div>
  )
}

/** The two buttons under the opening. Without `onSkip` the drawing is over and a status line takes its place. */
export function IntroActions({ onClose, onSkip }: { onClose?: () => void; onSkip?: () => void }) {
  return (
    <div className="sketch-intro-actions">
      <button className="sketch-btn" onClick={onClose}><Pen name="back"/> Portfolio</button>
      {onSkip || !onClose
        ? <button className="sketch-btn" onClick={onSkip}>Skip animation <Pen name="next"/></button>
        : <span role="status">Opening the valley…</span>}
    </div>
  )
}
