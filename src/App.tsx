import { lazy, Suspense, useCallback, useEffect, useState, type ReactElement } from 'react'
import { LazyMotion, domAnimation, m } from 'framer-motion'
import Cursor from './components/Cursor'
import Background from './components/Background'
import ErrorBoundary from './components/ErrorBoundary'
import Navbar from './components/Navbar'
import ScrollRail from './components/ScrollRail'
import Hero from './components/Hero'
import LazySection from './components/LazySection'
import Footer from './components/Footer'
// BeyondBuild and Toolkit stay in the main bundle (about 5 KiB gzipped
// together). A lazy mount that lands after the viewport has passed the section
// grows the page above the viewport and shifts everything in view.
import BeyondBuild from './components/BeyondBuild'
import Toolkit from './components/Toolkit'
import { GyroscopeProvider } from './context/GyroscopeContext'
import { useCustomCursor } from './utils/nativeCursor'
import { storageGet, storageSet } from './utils/safeStorage'
import { whenIdle } from './utils/whenIdle'
import { JOURNEYS, ROLE_JOURNEYS, journeyAt } from './components/stage/route'

const SketchbookOverlay = lazy(() => import('./components/SketchbookTerrain/SketchbookOverlay'))
// The chunk carries GSAP (about 30 KB gzip). DeferredTargetCursor decides when it is requested.
const TargetCursor = lazy(() => import('./components/TargetCursor'))
// Lenis smooth scrolling and the page's scroll signal. Lazy, so Lenis stays out
// of the entry chunk.
const ScrollProvider = lazy(() => import('./scroll/ScrollProvider'))
const Analytics = lazy(() =>
  import('@vercel/analytics/react').then(({ Analytics: AnalyticsComponent }) => ({
    default: AnalyticsComponent,
  })),
)

const Journey = lazy(() => import('./components/Journey'))
const Projects = lazy(() => import('./components/Projects'))
const Constellation = lazy(() => import('./components/constellation/Constellation'))

const ANALYTICS_ENABLED = !['localhost', '127.0.0.1'].includes(window.location.hostname)

const SKETCHBOOK_VISITED_KEY = 'sketchbook-visited'
/** Length of the page's return animation in sketchbook.css, in ms. */
const SKETCHBOOK_RETURN_MS = 900
const KONAMI_CODE = [
  'ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown',
  'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a',
]

/** `?sketchTutorial=1` (or `true`) shows the sketchbook's tutorial on every open. */
const shouldForceSketchbookTutorial = () => {
  const tutorialParam = new URLSearchParams(window.location.search).get('sketchTutorial')?.toLowerCase()
  return tutorialParam === '1' || tutorialParam === 'true'
}

// Replaces a content section that crashed. It keeps the section's anchor id,
// so navbar links still have a target.
const SectionFallback = ({ id, className }: { id: string; className: string }) => (
  <section id={id} className={className}>
    <p className="section-fallback">This section failed to load. Refresh the page to try again.</p>
  </section>
)

interface SectionBoundaryProps {
  /** Names the section in error reports. */
  label: string
  children: ReactElement<{ id: string; className: string }>
}

/**
 * Gives one page section its own error boundary. The fallback takes the section's id and class from the child, so
 * each is written once.
 */
function SectionBoundary({ label, children }: SectionBoundaryProps) {
  const { id, className } = children.props
  return (
    <ErrorBoundary label={label} fallback={<SectionFallback id={id} className={className} />}>
      {children}
    </ErrorBoundary>
  )
}

/**
 * Mounts the target cursor at the first pointer movement or the first idle period after the load event, whichever
 * comes first. The target cursor draws nothing until the pointer has moved onto a link or a button, and the native
 * cursor is hidden by Cursor and main.tsx, so the page looks the same while the chunk is absent.
 */
function DeferredTargetCursor() {
  const [armed, setArmed] = useState(false)

  useEffect(() => {
    let cancel: (() => void) | null = null
    const arm = () => setArmed(true)
    const armWhenIdle = () => { cancel = whenIdle(arm, 2000) }
    window.addEventListener('pointermove', arm, { once: true, passive: true })
    if (document.readyState === 'complete') armWhenIdle()
    else window.addEventListener('load', armWhenIdle, { once: true })
    return () => {
      window.removeEventListener('pointermove', arm)
      window.removeEventListener('load', armWhenIdle)
      cancel?.()
    }
  }, [])

  if (!armed) return null
  return (
    <Suspense fallback={null}>
      <TargetCursor />
    </Suspense>
  )
}

// A direct load of a chapter's journey page hides every other section before the first paint. The chapter's
// useJourneyView owns the class from then on.
const journeyOnLoad = journeyAt(window.location.pathname, JOURNEYS)
if (journeyOnLoad) document.documentElement.classList.add('journey-open')
// A role's journey page does the same for the Journey section, whose useRolesView owns the class from then on.
const roleOnLoad = journeyAt(window.location.pathname, ROLE_JOURNEYS)
if (roleOnLoad) document.documentElement.classList.add('roles-open')

/** Keeps `name` on the root element while `on` is true. Stylesheets and Background read these classes. */
function useRootClass(name: string, on: boolean) {
  useEffect(() => {
    if (!on) return
    document.documentElement.classList.add(name)
    return () => document.documentElement.classList.remove(name)
  }, [name, on])
}

/**
 * - `open`: the overlay is mounted.
 * - `exiting`: the overlay is playing its exit animation and calls `finishExit` when it ends.
 * - `returning`: the overlay has unmounted and the page is playing its return animation.
 */
type SketchbookPhase = 'closed' | 'open' | 'exiting' | 'returning'

/** State of the hidden sketchbook. The Konami code is its only entry point. */
function useSketchbook() {
  const [phase, setPhase] = useState<SketchbookPhase>('closed')
  const [hasSeen, setHasSeen] = useState(() => storageGet(SKETCHBOOK_VISITED_KEY) === '1')
  const [showTutorial, setShowTutorial] = useState(false)

  const open = useCallback(() => {
    // The first visit shows the tutorial. Another tab may have made that visit, so storage is read again.
    const seen = hasSeen || storageGet(SKETCHBOOK_VISITED_KEY) === '1'
    setShowTutorial(shouldForceSketchbookTutorial() || !seen)
    setHasSeen(true)
    storageSet(SKETCHBOOK_VISITED_KEY, '1')
    // An overlay that is already exiting finishes its exit.
    setPhase((current) => (current === 'exiting' ? current : 'open'))
  }, [hasSeen])
  const close = useCallback(() => setPhase((current) => (current === 'open' ? 'exiting' : current)), [])
  const finishExit = useCallback(() => setPhase('returning'), [])

  useEffect(() => {
    if (phase !== 'returning') return
    const timer = window.setTimeout(() => setPhase('closed'), SKETCHBOOK_RETURN_MS)
    return () => window.clearTimeout(timer)
  }, [phase])

  useEffect(() => {
    let progress = 0
    const onKey = (e: KeyboardEvent) => {
      const { target } = e
      if (target instanceof HTMLElement && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key
      progress = key === KONAMI_CODE[progress] ? progress + 1 : (key === KONAMI_CODE[0] ? 1 : 0)
      if (progress === KONAMI_CODE.length) {
        progress = 0
        open()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  useRootClass('sketchbook-seen', hasSeen)
  // sketchbook-returning runs the page's return animation (sketchbook.css). It is set from the start of the exit
  // because Background resumes drawing when it appears, which must be before the overlay's sheet begins to lift.
  useRootClass('sketchbook-returning', phase === 'exiting' || phase === 'returning')

  return { phase, showTutorial, close, finishExit }
}

function App() {
  const customCursor = useCustomCursor()
  const sketchbook = useSketchbook()

  // A native drag, such as dragging an image, stops mouse and pointer move events, which would freeze the custom
  // cursor until the drop. Cancelling dragstart keeps the moves coming.
  useEffect(() => {
    const preventDrag = (e: DragEvent) => e.preventDefault()
    document.addEventListener('dragstart', preventDrag)
    return () => document.removeEventListener('dragstart', preventDrag)
  }, [])

  return (
    <LazyMotion features={domAnimation} strict>
      <GyroscopeProvider>
        {customCursor && <Cursor />}
        {customCursor && <DeferredTargetCursor />}
        <div className="vintage-overlay" />
        <m.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.35 }}>
          <ErrorBoundary label="Background">
            <Background />
          </ErrorBoundary>
          <Suspense fallback={null}>
            <ScrollProvider />
          </Suspense>
          <a href="#main-content" className="skip-link">Skip to content</a>
          <Navbar />
          <ScrollRail />
          <main id="main-content">
            <Hero />
            <SectionBoundary label="Journey">
              <LazySection id="journey" className="section journey" component={Journey} margin="1600px 0px" eager={!!roleOnLoad} />
            </SectionBoundary>
            <SectionBoundary label="Projects">
              <LazySection id="projects" className="section projects section--wide" component={Projects} margin="1600px 0px" eager={!!journeyOnLoad} />
            </SectionBoundary>
            <SectionBoundary label="BeyondBuild">
              <section id="life" className="section beyond"><BeyondBuild /></section>
            </SectionBoundary>
            <SectionBoundary label="Toolkit">
              <section id="skills" className="section toolkit"><Toolkit /></section>
            </SectionBoundary>
            <SectionBoundary label="Constellation">
              <LazySection id="constellation" className="section constellation-section" component={Constellation} margin="1200px 0px" crawlerEager={false} />
            </SectionBoundary>
          </main>
          <Footer />
        </m.div>

        {(sketchbook.phase === 'open' || sketchbook.phase === 'exiting') && (
          <ErrorBoundary label="Sketchbook">
            <Suspense fallback={null}>
              <SketchbookOverlay
                onClose={sketchbook.close}
                isExiting={sketchbook.phase === 'exiting'}
                onExitAnimationDone={sketchbook.finishExit}
                showTutorialOnStart={sketchbook.showTutorial}
              />
            </Suspense>
          </ErrorBoundary>
        )}
        {ANALYTICS_ENABLED && (
          <Suspense fallback={null}>
            <Analytics />
          </Suspense>
        )}
      </GyroscopeProvider>
    </LazyMotion>
  )
}

export default App
