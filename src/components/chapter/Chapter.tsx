import { lazy, memo, Suspense, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import Printed from '../hero/Printed'
import { sceneProgress } from '../hero/world'
import { layoutLabelRows } from '../stage/labels'
import { actAt, actWindows, lerp, previewProgress, previewTravel, totalSpan, trackRests } from '../stage/timeline'
import { savesData, whenIdle } from '../../utils/whenIdle'
import type { ChapterFrame } from './ChapterCanvas'
import { FLOOR_GAP, PRINT_SPEED, placeHit, placeLabels, placeLeaders, prefersReduced, rideCopy, typeReadout, type Ride } from '../stage/dom'
import { useFocusAct, useNearBoot, usePinnedStage, usePrintGate, useWheelDetent, type StageControl } from '../stage/stageHooks'
import type { ChapterStory } from './types'
import { useJourneyView } from '../stage/useJourneyView'
import '../../styles/teardown.css'
import '../../styles/chapter.css'

const ChapterCanvas = lazy(() => import('./ChapterCanvas'))

type Mode = 'dom' | 'gl' | 'static'

/** The phone layout's copy floor before the scene's first frame, as a share of the stage height (teardown.css's 58%). */
const FLOOR_FALLBACK = 0.58
/** Theme stylesheets already added to the document, by URL. */
const fontsLoaded = new Set<string>()

/**
 * A project told as a pinned, scroll-driven chapter. It has the same two views as ParkiWell's teardown: the home
 * page preview pins the arrival and holds it with the centrepiece clickable, and the journey page at /<id> pins
 * the whole story. The story's theme sets fonts and colours through custom properties on the section. The copy
 * is real DOM in reading order, and the canvas only draws.
 */
function Chapter({ story }: { story: ChapterStory }) {
  const [track, setTrack] = useState<HTMLElement | null>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const railRef = useRef<HTMLDivElement>(null)
  const linesRef = useRef<SVGSVGElement>(null)
  const hitRef = useRef<HTMLButtonElement>(null)
  const modeRef = useRef<Mode>('dom')
  const ridesRef = useRef<Ride[]>([])
  const floorRef = useRef(-1)
  /** The phone layout's floor from the last frame, stage px. */
  const frameFloorRef = useRef(0)
  const controlRef = useRef<StageControl | null>(null)
  const progressRef = useRef(0)
  const [mode, setMode] = useState<Mode>(() => (prefersReduced() ? 'static' : 'dom'))
  const [failed, setFailed] = useState(false)
  const [act, setAct] = useState(0)
  const actRef = useRef(0)
  /** The chosen value per command, for the act's choice buttons. */
  const [chosen, setChosen] = useState<Record<string, string>>({})
  const choose = useCallback((command: string, value: string) => {
    setChosen((current) => ({ ...current, [command]: value }))
    controlRef.current?.command?.(command, value)
  }, [])
  const isStatic = mode === 'static'
  const { printed, requestPrint, allowPrint } = usePrintGate()
  const pinMeasureRef = usePinnedStage(track, !isStatic, `chapter:${story.id}`, requestPrint)
  const { view, viewRef, open, back, returnRef } = useJourneyView({
    id: story.id,
    title: `${story.name} ${story.titleNoun} · Jesse Chen`,
    acts: story.acts,
    track,
    stageRef,
    controlRef,
    progressRef,
    pinMeasureRef,
  })
  const windows = useMemo(() => actWindows(story.acts), [story])
  /** The first act with a readout, whose phone ride keeps it clear of the stage's bottom while it types, or -1. */
  const readoutIndex = useMemo(() => story.acts.findIndex((a) => a.readout?.length), [story])
  const travel = view === 'journey' ? totalSpan(story.acts) : previewTravel(story.acts)
  const toProgress = useCallback((fraction: number) => (viewRef.current === 'preview' ? previewProgress(fraction, story.acts) : fraction), [story, viewRef])
  const near = useNearBoot(track, mode !== 'static' && !failed, viewRef)

  useEffect(() => { modeRef.current = mode }, [mode])
  useEffect(() => { actRef.current = act }, [act])

  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onChange = () => setMode(query.matches ? 'static' : 'dom')
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [])

  // Prefetch the canvas chunk and the scene module in an idle period after mount, so the boot at the near margin
  // finds both cached. Reduced motion never boots a canvas and skips them. A failed prefetch is ignored here, and
  // the boot then falls back to the poster.
  useEffect(() => {
    if (isStatic || savesData()) return
    return whenIdle(() => {
      import('./ChapterCanvas').catch(() => undefined)
      story.scene().catch(() => undefined)
    }, 2000)
  }, [isStatic, story])

  // The theme's fonts load as the chapter nears, or at once on its journey page or under reduced motion.
  useEffect(() => {
    if (!(near || view === 'journey' || isStatic) || fontsLoaded.has(story.theme.fontsHref)) return
    fontsLoaded.add(story.theme.fontsHref)
    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.href = story.theme.fontsHref
    document.head.appendChild(link)
  }, [near, view, isStatic, story])

  const detentRests = useCallback(
    () => trackRests(windows.map((w, i) => lerp(w.start, w.end, story.restLocal[i] ?? 0.7)), story.acts, viewRef.current === 'preview'),
    [windows, story, viewRef],
  )
  useWheelDetent(track, stageRef, mode !== 'static', detentRests)
  useFocusAct(track, stageRef, mode !== 'static', windows, actRef, viewRef)

  // On phones the copy region starts FLOOR_GAP below the scene's lowest projected point.
  const floorAt = useCallback((stageH: number) => (
    modeRef.current === 'gl' && frameFloorRef.current > 0 ? frameFloorRef.current + FLOOR_GAP : stageH * FLOOR_FALLBACK
  ), [])

  const follow = useCallback((progress: number) => {
    progressRef.current = progress
    const current = actAt(windows, progress)
    setAct(current.index)
    if (progress > 0) requestPrint()
    const stage = stageRef.current
    const rail = railRef.current
    if (!stage || !rail) return
    ridesRef.current = rideCopy(stage, rail, windows, progress, floorAt, readoutIndex, floorRef)
    if (story.acts[current.index]?.readout?.length) typeReadout(rail.children[current.index], current.local)
  }, [windows, story, readoutIndex, floorAt, requestPrint])

  useEffect(() => {
    if (!track || mode !== 'dom') return
    let raf = 0
    const update = () => {
      raf = 0
      const top = track.getBoundingClientRect().top + window.scrollY
      follow(toProgress(sceneProgress(window.scrollY - top, track.offsetHeight, stageRef.current?.clientHeight || window.innerHeight)))
    }
    const schedule = () => { if (!raf) raf = requestAnimationFrame(update) }
    schedule()
    window.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule, { passive: true })
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
    }
  }, [track, mode, follow, toProgress, view])

  // Places the panel labels, the leader lines, and the centrepiece's click target for one frame. Every rect is read
  // before the first write.
  const placeOverlay = useCallback((frame: ChapterFrame) => {
    const stage = stageRef.current
    const svg = linesRef.current
    if (!stage || !svg) return
    const stageRect = stage.getBoundingClientRect()
    const labels = Array.from(stage.querySelectorAll<HTMLElement>('.teardown__card-label'))
    const sizes = labels.map((label) => ({ w: label.offsetWidth, h: label.offsetHeight }))
    placeLeaders(stage, railRef.current, svg, stageRect, ridesRef.current, modeRef.current === 'gl' ? frame.anchors : null)
    placeLabels(labels, layoutLabelRows(frame.panels, sizes, { width: stageRect.width, height: stageRect.height }))
    placeHit(hitRef.current, frame.hit)
  }, [])
  const onFrame = useCallback((frame: ChapterFrame) => {
    frameFloorRef.current = frame.floor
    if (modeRef.current === 'gl') follow(frame.progress)
    placeOverlay(frame)
  }, [follow, placeOverlay])
  const onReady = useCallback((formMs: number) => {
    setMode((m) => (m === 'static' ? m : 'gl'))
    window.setTimeout(allowPrint, formMs ? formMs * 0.7 : 300)
  }, [allowPrint])
  const onFallback = useCallback(() => {
    allowPrint()
    setFailed(true)
    setMode((m) => (m === 'static' ? m : 'dom'))
  }, [allowPrint])

  const isActive = (index: number) => isStatic || index === act
  const actKey = story.acts[act]?.key ?? story.acts[0].key
  const titleId = `project-${story.id}-title`
  const tipId = `chapter-${story.id}-tip`
  const sectionStyle = { ...story.theme.vars, '--teardown-travel': travel } as CSSProperties
  const lastIndex = story.acts.length - 1

  return (
    <section
      ref={setTrack}
      id={`project-${story.id}`}
      className={`teardown story story--${story.id} teardown--${view}${view === 'journey' ? ' is-journey' : ''} ${isStatic ? 'teardown--static' : `is-${mode}`}${!isStatic && mode === 'dom' && !failed ? ' is-loading' : ''}`}
      style={sectionStyle}
      data-act={isStatic ? undefined : actKey}
      aria-labelledby={titleId}
    >
      <div ref={stageRef} className="teardown__stage">
        {!isStatic && failed && (
          <div className="teardown__dom-stage story__poster">
            <img src={story.poster.src} alt={story.poster.alt} loading="lazy" decoding="async" />
          </div>
        )}
        {!isStatic && near && !failed && track && (
          <Suspense fallback={null}>
            <ChapterCanvas story={story} track={track} onFrame={onFrame} onReady={onReady} onFallback={onFallback} view={viewRef} control={controlRef} />
          </Suspense>
        )}
        {/* The centrepiece opens the journey. This target follows its projected bounds, and the open button in the
            arrival copy is the keyboard and screen-reader control for the same action. */}
        {!isStatic && view === 'preview' && mode === 'gl' && (
          <button ref={hitRef} type="button" className="teardown__phone-hit" aria-hidden="true" tabIndex={-1} onClick={open} />
        )}
        <svg ref={linesRef} className="teardown__leaders" aria-hidden="true">
          <defs>
            <marker id={tipId} viewBox="0 0 5 5" refX="2.5" refY="2.5" markerWidth="5" markerHeight="5" markerUnits="userSpaceOnUse">
              <rect width="5" height="5" className="story__tip" />
            </marker>
          </defs>
          {story.acts.flatMap((a, ai) => a.callouts.map((c) => (
            <path key={`${ai}:${c.anchor}`} data-anchor={`${ai}:${c.anchor}`} pathLength={1} markerEnd={`url(#${tipId})`} />
          )))}
        </svg>

        <div ref={railRef} className="teardown__rail">
          {story.acts.map((a, ai) => {
            if (isStatic && view === 'preview' && ai > 0) return null
            return (
              <div
                key={a.key}
                className={`teardown__act teardown__act--${a.key}${ai === 0 ? ' teardown__act--arrival' : ''}${ai === lastIndex ? ' teardown__act--close' : ''}${isActive(ai) ? ' is-active' : ''}`}
                data-act-key={a.key}
                inert={view === 'preview' ? ai > 0 : !isActive(ai) && ai !== lastIndex}
              >
                {isStatic && ai === 0 && <img className="story__static-poster" src={story.poster.src} alt={story.poster.alt} loading="lazy" decoding="async" />}
                {ai === 0 ? (
                  <>
                    <h3 id={titleId} className="teardown__title">
                      {isStatic ? <span>{a.lines[0]}</span> : printed ? <span><Printed text={a.lines[0]} delay={0} speed={PRINT_SPEED} /></span> : (
                        <>
                          <span className="sr-only">{a.lines[0]}</span>
                          <span className="teardown__unprinted" aria-hidden="true">{a.lines[0]}</span>
                        </>
                      )}
                    </h3>
                    {a.lines.slice(1).map((line, i) => (
                      <p key={line} className={`teardown__line${i === 0 ? ' teardown__lede' : ''}`}>{line}</p>
                    ))}
                    <button type="button" className="teardown__open" data-journey={story.id} onClick={open} inert={view !== 'preview'}>
                      [ step inside <span aria-hidden="true">→</span> ]
                    </button>
                  </>
                ) : (
                  <>
                    {a.eyebrow && <p className="teardown__eyebrow"><span aria-hidden="true">// </span>{a.eyebrow}</p>}
                    {a.lines.map((line) => <p key={line} className="teardown__line">{line}</p>)}
                  </>
                )}
                {a.choices && a.choices.length > 0 && !isStatic && (
                  <p className="story__choices">
                    {a.choices.map((c, k) => {
                      const on = (chosen[c.command] ?? a.choices?.[0]?.value) === c.value
                      return (
                        <button key={c.value} type="button" className={`story__choice${on ? ' is-on' : ''}`} aria-pressed={on} onClick={() => choose(c.command, c.value)} data-index={k}>
                          [ {c.label} ]
                        </button>
                      )
                    })}
                  </p>
                )}
                {a.readout && a.readout.length > 0 && (
                  <ul className="teardown__readout">
                    {a.readout.map((line) => (
                      <li key={line}><span className="teardown__prompt" aria-hidden="true">$</span> {line}</li>
                    ))}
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
                    <p className="teardown__tags">{story.tags.map((t) => <span key={t} className="teardown__tag">[{t}]</span>)}</p>
                    {story.links.length > 0 && (
                      <p className="teardown__links">
                        {story.links.map((l) => (
                          <a key={l.href} href={l.href} target="_blank" rel="noopener noreferrer" className="teardown__link">[ {l.label} ↗ ]</a>
                        ))}
                      </p>
                    )}
                    {story.credit && <p className="story__credit">{story.credit}</p>}
                    {view === 'journey' && !isStatic && (
                      <p ref={returnRef} className="teardown__return" aria-hidden="true">
                        <span>// keep scrolling to return home</span>
                        <span className="teardown__return-bar" />
                      </p>
                    )}
                  </>
                )}
              </div>
            )
          })}
        </div>

        {!isStatic && story.panels.length > 0 && (
          <ol className="teardown__cards is-active" aria-label={`${story.name} highlights`}>
            {story.panels.map((label) => <li key={label} className="teardown__card-label">{label}</li>)}
          </ol>
        )}
      </div>
      <button type="button" className={`teardown__back${view === 'journey' ? ' is-shown' : ''}`} onClick={back} inert={view !== 'journey'}>
        [ <span aria-hidden="true">←</span> back ]
      </button>
    </section>
  )
}

export default memo(Chapter)
