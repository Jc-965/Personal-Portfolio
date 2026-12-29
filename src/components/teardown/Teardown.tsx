import { lazy, memo, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import PhoneFrame from '../PhoneFrame'
import Printed from '../hero/Printed'
import { sceneProgress } from '../hero/world'
import { FLOOR_GAP, NARROW_MAX, PRINT_SPEED, placeHit, placeLabels, placeLeaders, prefersReduced, rideCopy, typeReadout, type Ride } from '../stage/dom'
import { useFocusAct, useNearBoot, usePinnedStage, usePrintGate, useWheelDetent, type StageControl } from '../stage/stageHooks'
import { useJourneyView } from '../stage/useJourneyView'
import { savesData, whenIdle } from '../../utils/whenIdle'
import type { ActKey, ScreenKey, TeardownStory } from '../../content/teardown/types'
import type { TeardownFrame } from './TeardownCanvas'
import { layoutCardLabels } from '../stage/labels'
import type { Interaction } from '../stage/interaction'
import { ACT_SCREEN, PHONE, poseAt, projectPoint, projectRect, restPoints, type Pose, type WorldRect } from './rig'
import { actAt, actWindows, previewProgress, previewTravel, smoothRamp, totalSpan, trackRests } from '../stage/timeline'
import '../../styles/teardown.css'

const TeardownCanvas = lazy(() => import('./TeardownCanvas'))

type Mode = 'dom' | 'gl' | 'static'

/** Acts that show a phone in the reduced-motion layout. Each shows the rig's screen for that act, so the hand act's callouts sit beside the form they describe. */
const STATIC_PHONE_ACTS: ReadonlySet<ActKey> = new Set<ActKey>(['arrival', 'hand', 'day', 'coach', 'close'])
const AMBER = '#eab76a'
/** A product part counts toward the floor once its opacity reaches this, so a card fading in or out off frame does not move the copy. */
const FLOOR_OPACITY = 0.05
/** The pointer state the phone layout's floor is computed with. Teardown does not track the pointer, so the floor ignores tilt and drag. */
const STILL: Interaction = { dragYaw: 0, tiltX: 0, tiltY: 0 }
/** Explode values over which a glass leader draws in, so none lands on layers that are still stacked together. */
const GLASS_APART: readonly [number, number] = [0.5, 0.8]

/**
 * Lowest projected point of the product as a fraction of the stage height, 0 when nothing projects. A part
 * counts while its opacity is at least FLOOR_OPACITY and its projection crosses the frame's width, so the
 * deck's cards move the floor only while they are in frame. The coach figure counts by its feet, `coachLow`
 * being the skeleton's lowest body-centred y.
 */
function productFloor(pose: Pose, aspect: number, coachLow: number): number {
  let low = 0
  const rect = (part: WorldRect) => {
    const bounds = projectRect(pose, part, aspect)
    if (bounds && bounds.right > 0 && bounds.left < 1) low = Math.max(low, bounds.bottom)
  }
  const { phone } = pose
  rect({ center: phone.pos, right: phone.right, up: phone.up, halfW: PHONE.hx, halfH: PHONE.hy })
  rect({ center: pose.glass.center, right: phone.right, up: phone.up, halfW: PHONE.sx, halfH: PHONE.sy })
  for (const plane of [pose.screen, pose.code, ...pose.cards]) {
    if (plane.opacity >= FLOOR_OPACITY) rect(plane)
  }
  if (pose.coach.amount > 0.01) {
    const feet = projectPoint(pose, [pose.coach.pos[0], pose.coach.pos[1] + coachLow * pose.coach.scale, pose.coach.pos[2]], aspect)
    if (feet) low = Math.max(low, feet.y)
  }
  return low
}

/**
 * One project told as a pinned teardown, in two views of one instance. The home page's preview pins the arrival
 * only and holds it with the phone clickable. The journey, an in-app history entry at journeyPath, pins the whole
 * story. Switching views changes the track's travel and the scroll offset in one frame while the stage stays
 * pinned, so the renderer keeps running and the frame does not change. The track's height reserves the pinned
 * travel up front, so the page never grows under the reader. Copy is real DOM in reading order, and the canvas only
 * draws.
 *
 * Three modes: `gl` once TeardownCanvas is ready, `dom` while it loads (the stage stays empty) and after a WebGL
 * failure (a DOM phone stands in), and `static`, the stacked reduced-motion layout that never loads the canvas.
 */
function Teardown({ story }: { story: TeardownStory }) {
  const [track, setTrack] = useState<HTMLElement | null>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const railRef = useRef<HTMLDivElement>(null)
  const linesRef = useRef<SVGSVGElement>(null)
  const modeRef = useRef<Mode>('dom')
  /** Each act's ride from the last follow, in act order. placeOverlay draws the leader lines from it. */
  const ridesRef = useRef<Ride[]>([])
  /** The --copy-floor last written to the rail, CSS px, so an unchanged floor costs no layout. */
  const floorRef = useRef(-1)
  const [mode, setMode] = useState<Mode>(() => (prefersReduced() ? 'static' : 'dom'))
  const [failed, setFailed] = useState(false)
  const [act, setAct] = useState(0)
  const actRef = useRef(0)
  const controlRef = useRef<StageControl | null>(null)
  /** The story progress last shown, glided in gl mode. */
  const progressRef = useRef(0)
  const phoneHitRef = useRef<HTMLButtonElement>(null)
  const isStatic = mode === 'static'
  const { printed, requestPrint, allowPrint } = usePrintGate()
  const pinMeasureRef = usePinnedStage(track, !isStatic, 'teardown', requestPrint)
  const { view, viewRef, open, back, returnRef } = useJourneyView({
    id: story.id,
    title: `${story.name} teardown · Jesse Chen`,
    acts: story.acts,
    track,
    stageRef,
    controlRef,
    progressRef,
    pinMeasureRef,
  })
  const windows = useMemo(() => actWindows(story.acts), [story])
  const backdrops = useMemo(() => story.acts.map((a) => a.backdrop), [story])
  const coachLow = useMemo(() => story.pose.points.reduce((low, v, i) => (i % 2 ? Math.min(low, v) : low), 0), [story])
  const travel = view === 'journey' ? totalSpan(story.acts) : previewTravel(story.acts)
  /** Story progress at `fraction` of the track's travel in the current view. */
  const toProgress = useCallback((fraction: number) => (viewRef.current === 'preview' ? previewProgress(fraction, story.acts) : fraction), [story, viewRef])
  const proofIndex = story.acts.findIndex((a) => a.key === 'proof')
  const glassIndex = story.acts.findIndex((a) => a.key === 'glass')
  const screenOf = (key: ScreenKey) => story.screens.find((s) => s.key === key) ?? story.screens[0]
  // The DOM stage and the static layout draw no day cards, so their day and quiet acts show the first card's
  // screen instead of repeating the hand act's form, which the GL phone keeps under the cards.
  const screenFor = (actKey: ActKey) => screenOf((actKey === 'day' || actKey === 'quiet') && story.cards[0] ? story.cards[0].screen : ACT_SCREEN[actKey])

  useEffect(() => { modeRef.current = mode }, [mode])
  useEffect(() => { actRef.current = act }, [act])

  // The canvas chunk loads in an idle period once the teardown has mounted, so the boot at the near margin starts
  // from a module the browser already holds. Reduced motion never boots the canvas, so it never loads it.
  useEffect(() => {
    if (isStatic || savesData()) return
    return whenIdle(() => { import('./TeardownCanvas').catch(() => undefined) }, 2000)
  }, [isStatic])

  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onChange = () => setMode(query.matches ? 'static' : 'dom')
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [])

  // The phone layout's floor in stage px: the product's lowest projected point plus FLOOR_GAP. In gl mode it
  // comes from the rig at the glided progress, the same pose the canvas drew. In dom mode it is the bottom of
  // the DOM stage's phone.
  const floorAt = useCallback((stageH: number, progress: number, stage: HTMLElement) => {
    if (modeRef.current === 'gl') {
      const aspect = stage.clientWidth / stageH
      const pose = poseAt({ progress, windows, backdrops, narrow: true, aspect, interaction: STILL, poseFrames: story.pose.frames })
      return productFloor(pose, aspect, coachLow) * stageH + FLOOR_GAP
    }
    const phone = stage.querySelector<HTMLElement>('.teardown__dom-phones')
    return phone ? phone.offsetTop + phone.offsetHeight + FLOOR_GAP : 0
  }, [windows, backdrops, coachLow, story])

  // Sets the act, the arrival print, the copy ride, and the proof readout from one progress value. The
  // scroll listener calls it in dom mode and onFrame calls it with the canvas's glided progress in gl mode,
  // so the copy moves in step with the stage the reader sees. The proof readout's first line is about half typed
  // when the panel's ride brings it to full opacity at about 0.1 of the act, and the readout rests for about 0.57
  // viewport-heights before the stack closes at 0.8.
  const follow = useCallback((progress: number) => {
    progressRef.current = progress
    const current = actAt(windows, progress)
    setAct(current.index)
    if (progress > 0) requestPrint()
    const stage = stageRef.current
    const rail = railRef.current
    if (!stage || !rail) return
    ridesRef.current = rideCopy(stage, rail, windows, progress, floorAt, proofIndex, floorRef)
    if (current.index === proofIndex) typeReadout(rail.children[proofIndex], current.local)
  }, [windows, proofIndex, floorAt, requestPrint])

  // Scroll drives the copy only in dom mode, before the renderer is ready and after a fallback.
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

  useFocusAct(track, stageRef, mode !== 'static', windows, actRef, viewRef)

  const detentRests = useCallback(
    () => trackRests(restPoints(windows, window.innerWidth < NARROW_MAX), story.acts, viewRef.current === 'preview'),
    [windows, story, viewRef],
  )
  useWheelDetent(track, stageRef, mode !== 'static', detentRests)

  const near = useNearBoot(track, mode !== 'static' && !failed, viewRef)

  // Places the card labels, the leader lines, and the phone's click target for one frame. Runs after the copy ride,
  // so the callout rects it reads include this frame's ride. Every rect is read before the first write.
  const placeOverlay = useCallback((frame: TeardownFrame) => {
    const stage = stageRef.current
    const svg = linesRef.current
    if (!stage || !svg) return
    const stageRect = stage.getBoundingClientRect()
    // The labels are in story order, the order of frame.cards.
    const labels = Array.from(stage.querySelectorAll<HTMLElement>('.teardown__card-label'))
    const sizes = labels.map((label) => ({ w: label.offsetWidth, h: label.offsetHeight }))
    const glassGate = smoothRamp(frame.explode, GLASS_APART[0], GLASS_APART[1])
    placeLeaders(stage, railRef.current, svg, stageRect, ridesRef.current, modeRef.current === 'gl' ? frame.anchors : null, false, glassIndex, glassGate)
    placeLabels(labels, layoutCardLabels(frame.cards, sizes, { width: stageRect.width, height: stageRect.height }))
    // The phone's click target follows its projected screen, so the cursor locks onto the phone as it turns.
    placeHit(phoneHitRef.current, frame.phone)
  }, [glassIndex])
  const onFrame = useCallback((frame: TeardownFrame) => {
    if (modeRef.current === 'gl') follow(frame.progress)
    placeOverlay(frame)
  }, [follow, placeOverlay])

  // The title waits for the real phone. A canvas that appears mid-formation forms the phone over formMs, and the
  // print starts as that formation settles. One that appears before the formation lets the title print as the
  // stage arrives, after the canvas has begun to fade in.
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
  const actKey = story.acts[act]?.key ?? 'arrival'
  const domScreen = screenFor(actKey)
  // Every screen the DOM stage can show stays mounted, so an act change crossfades instead of cutting.
  const domScreens = Array.from(new Set(story.acts.map((a) => screenFor(a.key))))
  const titleId = `project-${story.id}-title`
  const tipId = `teardown-${story.id}-tip`

  return (
    <section
      ref={setTrack}
      id={`project-${story.id}`}
      className={`teardown teardown--${view}${view === 'journey' ? ' is-journey' : ''} ${isStatic ? 'teardown--static' : `is-${mode}`}${!isStatic && mode === 'dom' && !failed ? ' is-loading' : ''}`}
      style={{ '--teardown-travel': travel } as React.CSSProperties}
      data-act={isStatic ? undefined : actKey}
      aria-labelledby={titleId}
    >
      <div ref={stageRef} className="teardown__stage">
        {/* The DOM stage is the fallback where WebGL fails. While the renderer loads the stage stays empty, so the
            real phone forms from glyphs when it arrives instead of replacing a stand-in. */}
        {!isStatic && failed && (
          <div className="teardown__dom-stage">
            <div className="teardown__dom-phones">
              {domScreens.map((s) => (
                <PhoneFrame key={s.key} src={s.src} alt={s.alt} aspect={`${s.width} / ${s.height}`} accent={AMBER} className={s === domScreen ? 'is-active' : undefined} />
              ))}
            </div>
            {(actKey === 'glass' || actKey === 'proof') && <pre className="teardown__code" aria-hidden="true">{story.code}</pre>}
          </div>
        )}
        {!isStatic && near && !failed && track && (
          <Suspense fallback={null}>
            <TeardownCanvas story={story} track={track} onFrame={onFrame} onReady={onReady} onFallback={onFallback} view={viewRef} control={controlRef} />
          </Suspense>
        )}
        {/* The phone opens the journey. This target follows its projected screen (placeOverlay), and the open
            button in the arrival copy is the keyboard and screen-reader control for the same action. */}
        {!isStatic && view === 'preview' && mode === 'gl' && (
          <button ref={phoneHitRef} type="button" className="teardown__phone-hit" aria-hidden="true" tabIndex={-1} onClick={open} />
        )}
        <svg ref={linesRef} className="teardown__leaders" aria-hidden="true">
          <defs>
            <marker id={tipId} viewBox="0 0 5 5" refX="2.5" refY="2.5" markerWidth="5" markerHeight="5" markerUnits="userSpaceOnUse">
              <rect width="5" height="5" fill={AMBER} />
            </marker>
          </defs>
          {/* pathLength 1 lets placeOverlay draw each line with a dash of length 1, whatever its pixel length. */}
          {story.acts.flatMap((a, ai) => a.callouts.map((_, ci) => (
            <path key={`c:${ai}:${ci}`} data-anchor={`c:${ai}:${ci}`} pathLength={1} markerEnd={`url(#${tipId})`} />
          )))}
        </svg>

        <div ref={railRef} className="teardown__rail">
          {story.acts.map((a, ai) => {
            // The static preview stacks the arrival alone. The full stack belongs to the journey.
            if (isStatic && view === 'preview' && ai > 0) return null
            const phone = STATIC_PHONE_ACTS.has(a.key) ? screenFor(a.key) : null
            return (
              // In the journey the close act stays out of inert so its links keep their place in the tab order
              // (see onFocusIn). The preview reaches only the arrival, so every later act is inert there.
              <div
                key={a.key}
                className={`teardown__act teardown__act--${a.key}${isActive(ai) ? ' is-active' : ''}`}
                data-act-key={a.key}
                inert={view === 'preview' ? ai > 0 : !isActive(ai) && a.key !== 'close'}
              >
                {isStatic && phone && (
                  <PhoneFrame src={phone.src} alt={phone.alt} aspect={`${phone.width} / ${phone.height}`} accent={AMBER} className="teardown__static-phone" />
                )}
                {a.key === 'arrival' && (
                  <>
                    <h3 id={titleId} className="teardown__title">
                      {isStatic ? a.lines[0] : printed ? <Printed text={a.lines[0]} delay={0} speed={PRINT_SPEED} /> : (
                        // Hidden until the print starts, so the print never replaces visible text. The hidden
                        // copy holds the heading's box, and the sr-only copy holds its accessible name.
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
                      [ open the teardown <span aria-hidden="true">→</span> ]
                    </button>
                  </>
                )}
                {a.key === 'proof' && (
                  <ul className="teardown__readout">
                    {a.lines.map((line) => (
                      <li key={line}><span className="teardown__prompt" aria-hidden="true">$</span> {line}</li>
                    ))}
                  </ul>
                )}
                {a.key === 'coach' && (
                  <>
                    <p className="teardown__eyebrow"><span aria-hidden="true">// </span>{a.lines[0]}</p>
                    {a.lines.slice(1).map((line) => <p key={line} className="teardown__line">{line}</p>)}
                  </>
                )}
                {a.key !== 'arrival' && a.key !== 'proof' && a.key !== 'coach' && a.lines.map((line) => (
                  <p key={line} className="teardown__line">{line}</p>
                ))}
                {mode !== 'gl' && a.key === 'day' && (
                  <ul className="teardown__callouts">
                    {story.cards.map((card) => (
                      <li key={card.screen} className="teardown__callout">
                        <span className="teardown__slashes" aria-hidden="true">//</span> {card.label}
                      </li>
                    ))}
                  </ul>
                )}
                {a.callouts.length > 0 && (
                  <ul className="teardown__callouts teardown__callouts--anchored">
                    {a.callouts.map((c, ci) => (
                      <li key={c.text} className="teardown__callout" data-anchor={`c:${ai}:${ci}`} data-point={`c:${ai}:${ci}`} data-act={ai} data-index={ci}>
                        <span className="teardown__slashes" aria-hidden="true">//</span> {c.text}
                      </li>
                    ))}
                  </ul>
                )}
                {isStatic && a.key === 'glass' && <pre className="teardown__code">{story.code}</pre>}
                {a.key === 'close' && (
                  <>
                    <p className="teardown__tags">{story.tags.map((t) => <span key={t} className="teardown__tag">[{t}]</span>)}</p>
                    <p className="teardown__links">
                      {story.links.map((l) => (
                        <a key={l.href} href={l.href} target="_blank" rel="noopener noreferrer" className="teardown__link">[ {l.label} ↗ ]</a>
                      ))}
                    </p>
                  </>
                )}
                {a.key === 'close' && view === 'journey' && !isStatic && (
                  // Scrolling on past the end returns home. The bar fills with the push (--return).
                  <p ref={returnRef} className="teardown__return" aria-hidden="true">
                    <span>// keep scrolling to return home</span>
                    <span className="teardown__return-bar" />
                  </p>
                )}
              </div>
            )
          })}
        </div>

        {!isStatic && (
          <ol className={`teardown__cards${actKey === 'day' ? ' is-active' : ''}`} aria-label={`${story.name} features`}>
            {story.cards.map((card) => (
              <li key={card.screen} className="teardown__card-label">{card.label}</li>
            ))}
          </ol>
        )}
      </div>
      <button type="button" className={`teardown__back${view === 'journey' ? ' is-shown' : ''}`} onClick={back} inert={view !== 'journey'}>
        [ <span aria-hidden="true">←</span> back ]
      </button>
    </section>
  )
}

export default memo(Teardown)
