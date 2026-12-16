import { useEffect, useId, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import { MAX_PITCH, MAX_NOTES, MIN_NOTES, saveRidge } from '../ridgeProfile'
import { Pen } from './FieldArt'
import RidgeScene from './RidgeArt'
import { spacing, xAt, yAt } from './ridgeGeometry'
import useClarinet from './useClarinet'
import {
  INITIAL_SCORE, MARKS, PATTERNS, PITCHES, RHYTHMS, RHYTHM_ORDER, beatsOf, fillPattern, isRest, patternOf, readScore,
  saveRhythm, stepRhythm, type Score,
} from './rhythm'

const clamp = (n: number, max = MAX_PITCH) => Math.min(max, Math.max(0, Math.round(n)))

const watchTab = (onChange: () => void) => {
  document.addEventListener('visibilitychange', onChange)
  return () => document.removeEventListener('visibilitychange', onChange)
}

interface RidgeProps {
  initial: number[] | null
  onCommit?: (notes: number[] | null) => void
  onWalk?: (notes: number[]) => void
  hidden?: boolean
  paused?: boolean
}

/** Milliseconds a finger rests on a beat before the beat steps backward. */
const HOLD = 500

export default function Ridgeline({ initial, onCommit, onWalk, hidden, paused = false }: RidgeProps) {
  const [score, setScore] = useState(() => readScore(initial))
  const { notes, rhythm, tempo } = score
  const [past, setPast] = useState<Score[]>([])
  const [editing, setEditing] = useState(false)
  // The score after the most recent edit. Pointer events can arrive faster than React renders, so every edit
  // builds on this copy.
  const latest = useRef(score)
  // Name of the run that the last edit belongs to, such as a drag of the tempo slider or repeated steps of one
  // beat. A run shares one undo step.
  const streak = useRef('')
  const drag = useRef<{ id: number; index: number; pitch: number; edited: boolean } | null>(null)
  // One press on a beat steps it backward at most once, whether the hold timer or the context menu reports it first.
  const press = useRef({ touch: false, back: false })
  const holdTimer = useRef(0)
  const help = useId()
  // The peak under the pointer, the peak being dragged, and the peak that was last let go. `settled.turn`
  // changes on every release so that the same peak can settle twice in a row.
  const [near, setNear] = useState(-1)
  const [held, setHeld] = useState(-1)
  const [settled, setSettled] = useState({ index: -1, turn: 0 })
  const tabHidden = useSyncExternalStore(watchTab, () => document.hidden)
  const { active, playing, play, stop, error } = useClarinet(paused)
  const pattern = patternOf(rhythm)
  useEffect(() => () => window.clearTimeout(holdTimer.current), [])

  const commit = (next: Score | null) => {
    const pitches = next?.notes ?? null
    saveRidge(pitches)
    saveRhythm(next)
    onCommit?.(pitches)
  }
  const remember = () => {
    const previous = latest.current
    setPast(stack => [...stack.slice(-23), previous])
  }
  const change = (part: Partial<Score>, undoable = true, run = '') => {
    stop()
    if (undoable && !(run && run === streak.current)) remember()
    streak.current = run
    const next = { ...latest.current, ...part }
    latest.current = next
    setScore(next)
    commit(next)
  }
  const draw = (event: PointerEvent<HTMLDivElement>) => {
    const previous = drag.current
    if (paused || hidden || !event.isPrimary || event.button > 0) return
    const { notes } = latest.current
    const box = event.currentTarget.getBoundingClientRect()
    const index = clamp(((event.clientX - box.left) / box.width * 1200 - xAt(notes, 0)) / spacing(notes), notes.length - 1)
    if (event.type === 'pointerdown') {
      event.currentTarget.setPointerCapture(event.pointerId)
      stop()
    }
    // Keep the score quiet when the pointer is just passing over the sky or lake.
    if (event.pointerType === 'mouse') {
      const distance = Math.abs(event.clientY - box.top - yAt(notes[index]) / 800 * box.height)
      setNear(distance < 58 ? index : -1)
    }
    if (event.type !== 'pointerdown' && previous?.id !== event.pointerId) return
    setHeld(index)
    const pitch = clamp((yAt(0) - (event.clientY - box.top) / box.height * 800) / (yAt(0) - yAt(1)))
    const next = notes.slice()
    next[index] = pitch
    if (previous) {
      // A fast sweep on a phone can cross several peaks between two pointer events.
      const span = index - previous.index
      for (let n = 1; n < Math.abs(span); n++) {
        next[previous.index + n * Math.sign(span)] = clamp(previous.pitch + (pitch - previous.pitch) * n / Math.abs(span))
      }
    }
    const changed = next.some((p, i) => p !== notes[i])
    const edited = previous?.edited || changed
    if (edited && !previous?.edited) remember()
    drag.current = { id: event.pointerId, index, pitch, edited }
    if (changed) change({ notes: next }, false)
  }

  // A phrase that follows a pattern keeps following it as notes are added or removed.
  const resize = (count: number) => {
    const { notes, rhythm } = latest.current
    const followed = PATTERNS[patternOf(rhythm)]
    change({
      notes: count < notes.length ? notes.slice(0, count) : [...notes, notes[notes.length - 1]],
      rhythm: followed ? fillPattern(followed, count) : count < rhythm.length ? rhythm.slice(0, count) : [...rhythm, 2],
    })
  }
  const nudge = (index: number, by: number) => {
    change({ rhythm: latest.current.rhythm.map((beat, i) => i === index ? stepRhythm(beat, by) : beat) }, true, 'beat' + index)
  }
  const stepBack = (index: number) => {
    window.clearTimeout(holdTimer.current)
    if (press.current.back) return
    press.current.back = true
    nudge(index, -1)
  }
  const pressBeat = (event: PointerEvent, index: number) => {
    window.clearTimeout(holdTimer.current)
    press.current = { touch: event.pointerType !== 'mouse', back: false }
    if (press.current.touch) holdTimer.current = window.setTimeout(() => stepBack(index), HOLD)
  }
  const tapBeat = (index: number) => {
    // The click that ends a long press has already stepped the beat backward.
    if (press.current.back) press.current.back = false
    else nudge(index, 1)
  }
  const keyBeat = (event: KeyboardEvent, index: number) => {
    press.current.back = false
    const by = /^Arrow(Up|Right)$/.test(event.key) ? 1 : /^Arrow(Down|Left)$/.test(event.key) ? -1 : 0
    if (!by) return
    event.preventDefault()
    nudge(index, by)
  }

  return (
    <div className="ridge" data-dense={notes.length > 10 || undefined} data-still={paused || tabHidden || undefined}>
      <RidgeScene score={score} active={active}/>
      <div className="ridge-score" role="group" aria-label="Draw a melody" hidden={hidden}
        onPointerDown={draw} onPointerMove={draw} onPointerLeave={() => setNear(-1)}
        onLostPointerCapture={() => {
          const released = drag.current?.index
          if (released !== undefined) setSettled(({ turn }) => ({ index: released, turn: turn + 1 }))
          drag.current = null
          setHeld(-1)
        }}>
        {notes.map((pitch, i) => (
          <label key={i} className="ridge-note" data-playing={active === i || undefined} data-rest={isRest(rhythm[i]) || undefined}
            data-played={active > i || undefined}
            data-near={near === i || undefined} data-held={held === i || undefined}
            style={{ left: xAt(notes, i) / 12 + '%', top: yAt(pitch) / 8 + '%' }}>
            <input type="range" min="0" max={MAX_PITCH} value={pitch} aria-label={`Peak ${i + 1}`} aria-valuetext={PITCHES[pitch]}
              onChange={e => change({ notes: latest.current.notes.map((p, j) => j === i ? e.target.valueAsNumber : p) }, true, 'peak' + i)} />
            <i key={settled.index === i ? settled.turn : 0} className="ridge-knob" data-settle={settled.index === i || undefined}/>
            {isRest(rhythm[i]) ? <span>–</span> : (
              <span>{PITCHES[pitch][0]}{PITCHES[pitch].includes('♯') && <sup>♯</sup>}<small>{PITCHES[pitch].slice(-1)}</small></span>
            )}
          </label>
        ))}
      </div>
      <div className="ridge-instructions" hidden={hidden}>
        <p>{error ? 'Audio unavailable. Try again.' : 'Drag the peaks to write a melody.'}</p>
      </div>
      <div className="ridge-desk sketch-ui-surface" hidden={hidden}>
        <div className="ridge-editor" hidden={!editing}>
          <div className="ridge-timing">
            <button className="sketch-btn" aria-label="Remove last note" disabled={notes.length <= MIN_NOTES}
              onClick={() => resize(notes.length - 1)}>−</button>
            <span>{notes.length} notes</span>
            <button className="sketch-btn" aria-label="Add note" disabled={notes.length >= MAX_NOTES}
              onClick={() => resize(notes.length + 1)}>+</button>
            <label><input type="range" min="80" max="144" step="4" value={tempo} aria-label="Tempo"
              onChange={e => change({ tempo: e.target.valueAsNumber }, true, 'tempo')}/>{tempo} bpm</label>
          </div>
          <div className="ridge-patterns" role="group" aria-label="Rhythm patterns">
            {PATTERNS.map((choice, i) => (
              <button key={choice.name} className={'sketch-btn' + (i === pattern ? ' sketch-btn--active' : '')}
                aria-pressed={i === pattern}
                onClick={() => { if (i !== pattern) change({ rhythm: fillPattern(choice, notes.length) }) }}>
                {choice.name}
              </button>
            ))}
          </div>
          <p id={help}>Tap to change a beat. Hold or right-click to go back.</p>
          <div className="ridge-beats" role="group" aria-label="Note lengths" aria-describedby={help}>
            {rhythm.map((beat, i) => (
              <button key={i} role="slider" aria-label={`Note ${i + 1} length`} aria-valuetext={RHYTHMS[beat]}
                aria-valuemin={0} aria-valuemax={RHYTHM_ORDER.length - 1} aria-valuenow={RHYTHM_ORDER.indexOf(beat)}
                data-rest={isRest(beat) || undefined} data-playing={active === i || undefined}
                style={{ '--length': Math.sqrt(beatsOf(beat) / 3) } as CSSProperties}
                onClick={() => tapBeat(i)} onKeyDown={event => keyBeat(event, i)}
                onContextMenu={event => { event.preventDefault(); stepBack(i) }}
                onPointerDown={event => pressBeat(event, i)} onPointerUp={() => window.clearTimeout(holdTimer.current)}
                onPointerLeave={() => window.clearTimeout(holdTimer.current)}
                onPointerCancel={() => window.clearTimeout(holdTimer.current)}>
                <small>{i + 1}</small><b>{MARKS[beat]}</b>
              </button>
            ))}
          </div>
        </div>
        <div className="ridge-controls">
        <button className="sketch-btn sketch-btn--active" onClick={() => {
          streak.current = ''
          if (playing) stop()
          else { commit(score); void play(score) }
        }}>
          <svg className="ridge-play-icon" viewBox="0 0 18 18" aria-hidden="true" fill="currentColor">
            <path d={playing ? 'M3 3h12v12H3Z' : 'M4 1.5 16 9 4 16.5Z'}/>
          </svg>
          {playing ? 'Stop' : 'Play clarinet'}
        </button>
        <button className="sketch-btn" aria-expanded={editing} onClick={() => setEditing(v => !v)}>Rhythm</button>
        <button className="sketch-btn" disabled={!past.length} onClick={() => {
          change(past[past.length - 1], false)
          setPast(stack => stack.slice(0, -1))
        }}>Undo</button>
        <button className="sketch-btn" title="Restore the opening tune and clear the saved ridge" onClick={() => {
          stop()
          if (latest.current !== INITIAL_SCORE) remember()
          streak.current = ''
          latest.current = INITIAL_SCORE
          setScore(INITIAL_SCORE)
          commit(null)
        }}>Reset</button>
        {onWalk && <button className="sketch-btn" onClick={() => { commit(score); onWalk(notes) }}>Walk ridge <Pen name="next"/></button>}
        </div>
      </div>
    </div>
  )
}
