import { memo, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type CSSProperties, type Ref, type RefObject } from 'react'
import Printed from '../hero/Printed'
import { sceneProgress } from '../hero/world'
import { usePinnedStage, usePrintGate, useWheelDetent } from '../stage/stageHooks'
import { FLOOR_GAP, PRINT_SPEED, placeLabels, placeLeaders, rideCopy, typeReadout, type Ride } from '../stage/dom'
import { layoutLabelRows } from '../stage/labels'
import { actAt, actWindows, lerp, totalSpan } from '../stage/timeline'
import type { StageFrame } from './RolesStage'
import type { RoleFacts, RoleStory } from './types'
import '../../styles/teardown.css'

/** The phone layout's copy floor before the island's first frame, as a share of the stage height. */
const FLOOR_FALLBACK = 0.55
/** Milliseconds after the world's first ready frame before the title may print. */
const PRINT_DELAY = 500

export interface RoleJourneyHandle {
  onFrame(frame: StageFrame): void
  onReady(): void
}

export interface RoleJourneyProps {
  story: RoleStory
  facts: RoleFacts
  roles: readonly { id: string; company: string; accent: string }[]
  isStatic: boolean
  /** Set during the commit, before the section's layout effects attach the stage to this journey. */
  trackRef: RefObject<HTMLElement | null>
  stageRef: RefObject<HTMLDivElement | null>
  handle: Ref<RoleJourneyHandle>
  returnRef: Ref<HTMLParagraphElement | null>
  /** The start's hint, whose bar fills as input keeps pushing up at the journey's start. */
  startRef: Ref<HTMLParagraphElement | null>
  /** The next role's company, where scrolling on past the end leads, or null for the last role, which leads home. */
  next: string | null
  /** The previous role's company, where scrolling back up past the start leads, or null for the first role. */
  previous: string | null
  onBack(): void
  onSwitch(id: string): void
  /** The visitor's choices so far, by command. A world keeps its choice while the stage is up, so the section does too. */
  chosen: Readonly<Record<string, string>>
  onChoose(command: string, value: string): void
}

/**
 * One role's journey: a pinned track whose acts ride a copy card on the right of the island (below it on phones),
 * with leaders, panel labels, a rail of every role's stop along the bottom, and the back control. The island is
 * drawn by the section's shared stage, which calls `handle.onFrame` every frame. Under reduced motion the acts stack
 * in normal flow with the role's poster.
 */
function RoleJourney({ story, facts, roles, isStatic, trackRef, stageRef, handle, returnRef, startRef, next, previous, onBack, onSwitch, chosen, onChoose }: RoleJourneyProps) {
  const [track, setTrack] = useState<HTMLElement | null>(null)
  const localStage = useRef<HTMLDivElement>(null)
  const railRef = useRef<HTMLDivElement>(null)
  const linesRef = useRef<SVGSVGElement>(null)
  const ridesRef = useRef<Ride[]>([])
  /** The panel labels and their measured sizes, cleared whenever the stage resizes or the fonts load. */
  const labelsRef = useRef<{ els: HTMLElement[]; sizes: { w: number; h: number }[] } | null>(null)
  const floorRef = useRef(-1)
  const frameFloorRef = useRef(0)
  const [act, setAct] = useState(0)
  const [ready, setReady] = useState(false)
  const { printed, requestPrint, allowPrint } = usePrintGate()
  const windows = useMemo(() => actWindows(story.acts), [story])
  const travel = totalSpan(story.acts)
  const lastIndex = story.acts.length - 1

  const setTrackEl = useCallback((el: HTMLElement | null) => {
    trackRef.current = el
    setTrack(el)
  }, [trackRef])
  const setStageEl = useCallback((el: HTMLDivElement | null) => {
    stageRef.current = el
    localStage.current = el
  }, [stageRef])
  usePinnedStage(track, !isStatic, `role:${story.id}`, requestPrint)
  const rests = useCallback(() => windows.map((w, i) => lerp(w.start, w.end, story.restLocal[i] ?? 0.6)), [windows, story])
  useWheelDetent(track, localStage, !isStatic, rests)

  // On phones the copy region starts FLOOR_GAP below the island's lowest projected point.
  const floorAt = useCallback((stageH: number) => (frameFloorRef.current > 0 ? frameFloorRef.current + FLOOR_GAP : stageH * FLOOR_FALLBACK), [])
  const follow = useCallback((progress: number) => {
    const current = actAt(windows, progress)
    setAct(current.index)
    const stage = localStage.current
    const rail = railRef.current
    if (!stage || !rail) return
    // A role's readout rides in with the rest of its card, so no act is held clear of the stage's bottom (-1).
    ridesRef.current = rideCopy(stage, rail, windows, progress, floorAt, -1, floorRef)
    if (story.acts[current.index]?.readout?.length) typeReadout(rail.children[current.index], current.local)
  }, [windows, story, floorAt])

  // Before the island's first frame, and without WebGL, the copy follows the scroll directly.
  useEffect(() => {
    if (!track || ready) return
    let raf = 0
    const update = () => {
      raf = 0
      const top = track.getBoundingClientRect().top + window.scrollY
      follow(sceneProgress(window.scrollY - top, track.offsetHeight, localStage.current?.clientHeight || window.innerHeight))
    }
    const schedule = () => { if (!raf) raf = requestAnimationFrame(update) }
    schedule()
    window.addEventListener('scroll', schedule, { passive: true })
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('scroll', schedule)
    }
  }, [track, ready, follow])

  // Places the panel labels and the leader lines for one frame. The stage reports viewport px, so the panels and the
  // anchors are moved into stage px. Every rect is read before the first write.
  const placeOverlay = useCallback((frame: StageFrame) => {
    const stage = localStage.current
    const svg = linesRef.current
    if (!stage || !svg) return
    const stageRect = stage.getBoundingClientRect()
    // Label sizes are measured once per layout (labelsRef). Reading them every frame, after the previous frame's
    // writes, would force a layout pass per frame.
    if (!labelsRef.current) {
      const els = Array.from(stage.querySelectorAll<HTMLElement>('.teardown__card-label'))
      labelsRef.current = { els, sizes: els.map((label) => ({ w: label.offsetWidth, h: label.offsetHeight })) }
    }
    const { els: labels, sizes } = labelsRef.current
    const panels = frame.panels.map((panel) => ({
      ...panel,
      anchor: panel.anchor && { x: panel.anchor.x - stageRect.left, y: panel.anchor.y - stageRect.top },
      rect: panel.rect && { left: panel.rect.left - stageRect.left, top: panel.rect.top - stageRect.top, right: panel.rect.right - stageRect.left, bottom: panel.rect.bottom - stageRect.top },
    }))
    placeLeaders(stage, railRef.current, svg, stageRect, ridesRef.current, frame.anchors, true)
    placeLabels(labels, layoutLabelRows(panels, sizes, { width: stageRect.width, height: stageRect.height }))
  }, [])

  useImperativeHandle(handle, () => ({
    onFrame(frame) {
      frameFloorRef.current = frame.floor
      follow(frame.progress)
      placeOverlay(frame)
    },
    onReady() {
      setReady(true)
      window.setTimeout(allowPrint, PRINT_DELAY)
    },
  }), [follow, placeOverlay, allowPrint])

  useEffect(() => { if (isStatic) allowPrint() }, [isStatic, allowPrint])

  useEffect(() => {
    const stage = localStage.current
    if (!stage) return
    const reset = () => { labelsRef.current = null }
    const observer = new ResizeObserver(reset)
    observer.observe(stage)
    document.fonts?.ready.then(reset, () => undefined)
    return () => observer.disconnect()
  }, [])

  const titleId = `role-${story.id}-title`
  const tipId = `role-${story.id}-tip`
  const actKey = story.acts[act]?.key ?? story.acts[0].key
  const [title, lede, ...rest] = story.acts[0].lines
  const titleWords = title.split(' ').map((word, i, all) => ({ word, before: all.slice(0, i).join(' ').length + (i > 0 ? 1 : 0) }))

  return (
    <section
      ref={setTrackEl}
      className={`teardown role-journey role-journey--${story.id} teardown--journey is-journey ${isStatic ? 'teardown--static' : 'is-gl'}`}
      style={{ '--teardown-travel': travel, '--role-accent': facts.accent } as CSSProperties}
      data-act={isStatic ? undefined : actKey}
      data-ready={ready || undefined}
      aria-labelledby={titleId}
    >
      <div ref={setStageEl} className="teardown__stage">
        <svg ref={linesRef} className="teardown__leaders" aria-hidden="true">
          <defs>
            <marker id={tipId} viewBox="0 0 5 5" refX="2.5" refY="2.5" markerWidth="5" markerHeight="5" markerUnits="userSpaceOnUse">
              <rect width="5" height="5" className="role-journey__tip" />
            </marker>
          </defs>
          {story.acts.flatMap((a, ai) => a.callouts.map((c) => <path key={`${ai}:${c.anchor}`} data-anchor={`${ai}:${c.anchor}`} pathLength={1} markerEnd={`url(#${tipId})`} />))}
        </svg>

        <div ref={railRef} className="teardown__rail">
          {story.acts.map((a, ai) => (
            <div
              key={a.key}
              className={`teardown__act teardown__act--${a.key}${ai === 0 ? ' teardown__act--arrival' : ''}${ai === lastIndex ? ' teardown__act--close' : ''}${isStatic || ai === act ? ' is-active' : ''}`}
              data-act-key={a.key}
              inert={!isStatic && ai !== act && ai !== lastIndex}
            >
              {isStatic && ai === 0 && <img className="role-journey__poster" src={story.poster.src} alt={story.poster.alt} loading="lazy" decoding="async" />}
              {ai === 0 ? (
                <>
                  {!isStatic && previous && (
                    <p ref={startRef} className="teardown__return role-journey__previous" aria-hidden="true">
                      <span>{`// scroll up for ${previous}`}</span>
                      <span className="teardown__return-bar" />
                    </p>
                  )}
                  <p className="teardown__eyebrow role-journey__meta">{facts.period} · {facts.location}{facts.status ? ` · ${facts.status}` : ''}</p>
                  {/* Each word prints in its own unbreakable box, left to right, so the scramble's wider glyphs
                      cannot wrap a word across two lines while it prints. */}
                  <h3 id={titleId} className="teardown__title">
                    {isStatic ? title : titleWords.map(({ word, before }, i) => (
                      <span key={`${word}-${i}`}>
                        {i > 0 && ' '}
                        <span className="role-journey__word">
                          {printed ? <Printed text={word} delay={before * PRINT_SPEED} speed={PRINT_SPEED} /> : (
                            <>
                              <span className="sr-only">{word}</span>
                              <span className="teardown__unprinted" aria-hidden="true">{word}</span>
                            </>
                          )}
                        </span>
                      </span>
                    ))}
                  </h3>
                  {lede && <p className="teardown__line teardown__lede">{lede}</p>}
                  {rest.map((line) => <p key={line} className="teardown__line">{line}</p>)}
                </>
              ) : (
                <>
                  {a.eyebrow && <p className="teardown__eyebrow"><span aria-hidden="true">// </span>{a.eyebrow}</p>}
                  {a.lines.map((line) => <p key={line} className="teardown__line">{line}</p>)}
                </>
              )}
              {a.choices && a.choices.length > 0 && !isStatic && (
                <p className="role-journey__choices">
                  {a.choices.map((c) => {
                    const on = (chosen[c.command] ?? a.choices?.[0]?.value) === c.value
                    return (
                      <button key={c.value} type="button" className={`role-journey__choice${on ? ' is-on' : ''}`} aria-pressed={on} onClick={() => onChoose(c.command, c.value)}>
                        {c.label}
                      </button>
                    )
                  })}
                </p>
              )}
              {a.readout && a.readout.length > 0 && (
                <ul className="teardown__readout">
                  {a.readout.map((line) => <li key={line}><span className="teardown__prompt" aria-hidden="true">$</span> {line}</li>)}
                </ul>
              )}
              {a.callouts.length > 0 && (
                <ul className="teardown__callouts teardown__callouts--anchored">
                  {a.callouts.map((c, ci) => (
                    <li key={c.text} className="teardown__callout" data-anchor={`${ai}:${c.anchor}`} data-point={c.anchor} data-act={ai} data-index={ci}>
                      <span className="teardown__slashes" aria-hidden="true">//</span> {c.text}
                    </li>
                  ))}
                </ul>
              )}
              {ai === lastIndex && (
                <>
                  <p className="teardown__tags">{facts.stack.map((t) => <span key={t} className="teardown__tag">[{t}]</span>)}</p>
                  {story.links.length > 0 && (
                    <p className="teardown__links">
                      {story.links.map((l) => <a key={l.href} href={l.href} target="_blank" rel="noopener noreferrer" className="teardown__link">[ {l.label} ↗ ]</a>)}
                    </p>
                  )}
                  {story.credit && <p className="role-journey__credit">{story.credit}</p>}
                  {!isStatic && (
                    <p ref={returnRef} className="teardown__return" aria-hidden="true">
                      <span>{next ? `// keep scrolling for ${next}` : '// keep scrolling to return home'}</span>
                      <span className="teardown__return-bar" />
                    </p>
                  )}
                </>
              )}
            </div>
          ))}
        </div>

        {!isStatic && story.panels.length > 0 && (
          <ol className="teardown__cards is-active" aria-label={`${facts.company} highlights`}>
            {story.panels.map((label) => <li key={label} className="teardown__card-label">{label}</li>)}
          </ol>
        )}

        <nav className="role-journey__stops" aria-label="Other roles">
          {roles.map((r) => (
            <button
              key={r.id}
              type="button"
              className={`role-journey__stop${r.id === story.id ? ' is-on' : ''}`}
              style={{ '--stop-accent': r.accent } as CSSProperties}
              aria-current={r.id === story.id ? 'page' : undefined}
              onClick={() => onSwitch(r.id)}
            >
              {r.company}
            </button>
          ))}
        </nav>
      </div>
      <button type="button" className="teardown__back is-shown" onClick={onBack}>
        [ <span aria-hidden="true">←</span> back ]
      </button>
    </section>
  )
}

export default memo(RoleJourney)
