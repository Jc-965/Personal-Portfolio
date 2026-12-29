import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import portfolio from '../../content/portfolio.json'
import useDialogFocus from '../../hooks/useDialogFocus'
import { lenisRef } from '../../scroll/lenisRef'
import { journeyPath } from '../stage/route'
import { placesFrom, search, type Place } from './places'
import '../../styles/goto.css'

const PLACES = placesFrom(portfolio)
/** How long the prompt confirms a copied address before it closes, in ms. */
const COPIED_MS = 900

interface GoToProps {
  onClose: () => void
  /** Scrolls the home page to a section. */
  onSection: (href: string) => void
}

/**
 * Opens a role's or a project's journey. On the home page this presses the journey's own button, so the page keeps
 * its place for the way back. A section that has not mounted yet has no button, and an open journey hides the rest
 * of the page, so both cases load the journey's address.
 */
function openJourney(id: string) {
  const { classList } = document.documentElement
  const button = document.querySelector<HTMLButtonElement>(`[data-journey="${id}"]`)
  if (button && !classList.contains('roles-open') && !classList.contains('journey-open')) button.click()
  else window.location.assign(journeyPath(id))
}

/** The go-to prompt: a line to type in and the matching places on the site. */
export default function GoTo({ onClose, onSection }: GoToProps) {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const [copied, setCopied] = useState(false)
  const panelRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const found = useMemo(() => search(PLACES, query), [query])
  const current = found[Math.min(active, found.length - 1)]

  useDialogFocus(panelRef, onClose)
  // The hook takes the focus a frame later. Taking it here as well keeps what a fast typist types right after `/`.
  useEffect(() => { inputRef.current?.focus() }, [])

  // The page holds still under the prompt.
  useEffect(() => {
    const lenis = lenisRef.current
    lenis?.stop()
    return () => lenis?.start()
  }, [])

  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [active, query])

  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(onClose, COPIED_MS)
    return () => window.clearTimeout(timer)
  }, [copied, onClose])

  const go = ({ target }: Place) => {
    if (target.kind === 'copy') {
      navigator.clipboard?.writeText(target.text).then(() => setCopied(true), () => undefined)
      return
    }
    onClose()
    if (target.kind === 'link') window.open(target.href, '_blank', 'noreferrer')
    // The prompt restarts the smooth scroll and returns the focus as it closes, so the move waits for that.
    else requestAnimationFrame(() => (target.kind === 'section' ? onSection(target.href) : openJourney(target.id)))
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      if (current) go(current)
      return
    }
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
    if (!step || !found.length) return
    event.preventDefault()
    setActive((index) => (Math.min(index, found.length - 1) + step + found.length) % found.length)
  }

  return (
    <div className="goto" onPointerDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <div ref={panelRef} className="goto__panel" role="dialog" aria-modal="true" aria-label="Go to" data-target-cursor="off">
        <div className="goto__line">
          <span className="goto__prompt" aria-hidden="true">$ goto</span>
          <input
            ref={inputRef}
            className="goto__input"
            role="combobox"
            aria-label="Search the site"
            aria-expanded="true"
            aria-controls="goto-list"
            aria-autocomplete="list"
            aria-activedescendant={current ? `goto-${current.id}` : undefined}
            placeholder="a role, a project, a technology"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            enterKeyHint="go"
            value={query}
            onChange={(event) => { setQuery(event.target.value); setActive(0) }}
            onKeyDown={onKeyDown}
          />
          <button type="button" className="goto__close" onClick={onClose}>esc</button>
        </div>
        {/* Focus stays in the input, which owns the arrow keys and Enter. */}
        <ul ref={listRef} id="goto-list" className="goto__list" role="listbox" aria-label="Places" data-lenis-prevent>
          {found.map((place, index) => (
            <li
              key={place.id}
              id={`goto-${place.id}`}
              className="goto__item"
              role="option"
              aria-selected={place === current}
              data-group={query.trim() || found[index - 1]?.group === place.group ? undefined : place.group}
              onPointerMove={() => setActive(index)}
              onClick={() => go(place)}
              onKeyDown={onKeyDown}
            >
              <span className="goto__label">{place.label}</span>
              <span className="goto__detail">{place.target.kind === 'copy' && copied ? 'copied' : place.detail}</span>
            </li>
          ))}
        </ul>
        <p className="goto__status" role="status">{found.length ? '' : `goto: ${query.trim()}: nothing found`}</p>
      </div>
    </div>
  )
}
