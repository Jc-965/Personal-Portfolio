import { useState, useCallback } from 'react'
import { AnimatePresence } from 'framer-motion'
import EmailPopup from './EmailPopup'
import portfolio from '../content/portfolio.json'

export default function Footer() {
  const [showEmail, setShowEmail] = useState(false)
  // Kept stable because EmailPopup's focus handling restarts whenever onClose changes.
  const closeEmail = useCallback(() => setShowEmail(false), [])

  return (
    <footer className="footer" id="contact">
      <p>&copy; {new Date().getFullYear()} {portfolio.profile.name}</p>
      <div className="footer__socials" aria-label="Social links">
        <a
          className="footer__social-link"
          href={portfolio.profile.github}
          target="_blank"
          rel="noreferrer"
          aria-label="GitHub"
          title="GitHub"
        >
          <span className="footer__social-text">GitHub</span>
        </a>
        <button
          className="footer__social-link"
          onClick={() => setShowEmail(true)}
          aria-label="Send an email"
          title="Send an email"
        >
          <span className="footer__social-text">Email</span>
        </button>
        <a
          className="footer__social-link"
          href={portfolio.profile.linkedin}
          target="_blank"
          rel="noreferrer"
          aria-label="LinkedIn"
          title="LinkedIn"
        >
          <span className="footer__social-text">LinkedIn</span>
        </a>
      </div>
      <button
        className="back-to-top"
        onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
      >
        cd ~/ &uarr;
      </button>

      <AnimatePresence>
        {showEmail && <EmailPopup onClose={closeEmail} />}
      </AnimatePresence>
    </footer>
  )
}
