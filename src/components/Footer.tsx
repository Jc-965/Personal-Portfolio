import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { AnimatePresence } from 'framer-motion'
import portfolio from '../content/portfolio.json'

// Neither chunk is needed before the visitor reaches the end of the page.
const EndingWorld = lazy(() => import('./ending/EndingWorld'))
const loadEmailPopup = () => import('./EmailPopup')
const EmailPopup = lazy(loadEmailPopup)
const warmEmailPopup = () => { loadEmailPopup().catch(() => undefined) }

/** How far from the viewport the world behind the footer mounts. */
const WORLD_MARGIN = '150% 0px'
/** How long the copy button confirms a copy, in ms. */
const COPIED_MS = 2000

const { profile } = portfolio

function CopyEmail() {
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(false), COPIED_MS)
    return () => window.clearTimeout(timer)
  }, [copied])

  const copy = () => navigator.clipboard?.writeText(profile.email).then(() => setCopied(true), () => undefined)

  return (
    <button type="button" className="ending__action ending__copy-email" onClick={copy}>
      <span aria-live="polite">{copied ? 'copied' : 'copy'}</span><span className="sr-only"> email address</span>
    </button>
  )
}

/** The page's last screen: the contact details over the hero's world at sunrise. */
export default function Footer() {
  const ref = useRef<HTMLElement>(null)
  const [near, setNear] = useState(false)
  const [showEmail, setShowEmail] = useState(false)
  // Kept stable because EmailPopup's focus handling restarts whenever onClose changes.
  const closeEmail = useCallback(() => setShowEmail(false), [])

  useEffect(() => {
    if (!ref.current) return
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return
      setNear(true)
      observer.disconnect()
    }, { rootMargin: WORLD_MARGIN })
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [])

  return (
    <footer ref={ref} className="footer ending" id="contact" aria-labelledby="contact-title">
      {near && (
        <Suspense fallback={null}>
          <EndingWorld title={'GET IN\nTOUCH'} />
        </Suspense>
      )}
      <div className="ending__copy">
        <h2 id="contact-title" className="ending__title">Get in touch</h2>
        <p className="ending__email">
          <a href={`mailto:${profile.email}`}>{profile.email}</a>
          <CopyEmail />
        </p>
        <div className="ending__links">
          <button type="button" className="ending__action" onClick={() => setShowEmail(true)} onPointerEnter={warmEmailPopup} onFocus={warmEmailPopup}>
            message
          </button>
          <a className="ending__action" href={profile.github} target="_blank" rel="noreferrer">GitHub ↗</a>
          <a className="ending__action" href={profile.linkedin} target="_blank" rel="noreferrer">LinkedIn ↗</a>
        </div>
      </div>
      <div className="ending__bar">
        <p>&copy; {new Date().getFullYear()} {profile.name}</p>
        <button type="button" className="ending__action" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}>
          <span className="sr-only">Back to top: </span>cd ~/ &uarr;
        </button>
      </div>

      <Suspense fallback={null}>
        <AnimatePresence>
          {showEmail && <EmailPopup onClose={closeEmail} />}
        </AnimatePresence>
      </Suspense>
    </footer>
  )
}
