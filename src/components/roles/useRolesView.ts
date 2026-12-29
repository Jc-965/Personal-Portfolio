/**
 * Which role's journey is open, and the moves between the home page's rows and a journey. Opening pushes `/<id>`,
 * fades the home page, adds roles-open to the root (which hides every other section), and scrolls to the journey's
 * start. Moving to another role (the stops rail, scrolling on past a journey's end, or scrolling back up past its
 * start) replaces the history entry, so Back always returns home. A move back up lands at the previous journey's
 * end, and every other move at the journey's start. Closing (the back control, Escape, the browser's Back, or
 * scrolling on past the last role's end) lands on the current role's row, at the scroll offset the journey was
 * opened from if it was opened from that row.
 *
 * Every move first fades what it replaces, with the page held still, and only then changes the page. `onLeave`
 * starts the stage's part and returns the fade's milliseconds. The root carries roles-departing while the home page
 * fades out, roles-leaving while a journey's copy does, and roles-arriving while the home page fades back in. One
 * move runs at a time, and a press or a Back that arrives during one runs after it.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import { lenisRef } from '../../scroll/lenisRef'
import { useReturnAtEnd } from '../stage/stageHooks'
import { prefersReduced } from '../stage/dom'
import { journeyAt, journeyPath } from '../stage/route'
import { FLIGHT_MS, FORM_MS } from './timing'

/**
 * The root class while a role's journey is open. roles.css hides everything else under it. App.tsx adds it before
 * the first render on a direct load of a role's path.
 */
const ROLES_OPEN = 'roles-open'
/** The root classes of a move's fades: the home page out, a journey's copy out, and the home page back in. */
const ROLES_DEPARTING = 'roles-departing'
const ROLES_LEAVING = 'roles-leaving'
const ROLES_ARRIVING = 'roles-arriving'

const rowOf = (id: string) => document.getElementById(`role-${id}`)
/** Whether any of `id`'s row is on screen. */
const rowOnScreen = (id: string) => {
  const rect = rowOf(id)?.getBoundingClientRect()
  return !!rect && rect.height > 0 && rect.bottom > 0 && rect.top < window.innerHeight
}

export interface RolesViewOptions {
  ids: readonly string[]
  titleOf(id: string): string
  /** The open journey's pinned track. */
  trackRef: RefObject<HTMLElement | null>
  /**
   * Starts the stage's part of a move, and returns the milliseconds the page waits before it changes. For a close,
   * the home page is laid out during the call, and `landing` is the scroll offset the page will take.
   */
  onLeave(move: { kind: 'open' | 'close'; id: string; landing: number } | { kind: 'switch' }): number
  /** Runs after the view's layout and scroll have settled for an open, a move, or a close. */
  onSettled(change: { kind: 'open' | 'switch' | 'close'; id: string }): void
}

export function useRolesView({ ids, titleOf, trackRef, onLeave, onSettled }: RolesViewOptions) {
  const [openId, setOpenId] = useState<string | null>(() => journeyAt(window.location.pathname, ids))
  const openRef = useRef(openId)
  const pushedRef = useRef(false)
  const titleRef = useRef('')
  /** True from the start of a move until the page has settled after it. */
  const movingRef = useRef(false)
  const backPendingRef = useRef(false)
  /** The latest `leave`, for the end of a move that Back interrupted. */
  const leaveRef = useRef<() => void>(() => undefined)
  const returnRef = useRef<HTMLParagraphElement>(null)
  const startRef = useRef<HTMLParagraphElement>(null)
  /** Set when the browser's Back arrives during a move, which closes the journey once the move has settled. */
  const leaveNextRef = useRef(false)
  /** Where the home page was when a journey opened from its row, for the close that returns there. */
  const originRef = useRef<{ id: string; y: number; width: number; height: number } | null>(null)
  /** The last press on a row or a stop that arrived during a move, which runs once the move has settled. */
  const queuedRef = useRef<(() => void) | null>(null)
  /** The change waiting for its layout to commit, and whether its scroll lands at the journey's start or end. */
  const pendingRef = useRef<{ kind: 'open' | 'switch' | 'close'; id: string; at?: 'start' | 'end' } | null>(null)

  const enter = useCallback((id: string, kind: 'open' | 'switch', at: 'start' | 'end' = 'start') => {
    if (!titleRef.current) titleRef.current = document.title
    document.title = titleOf(id)
    document.documentElement.classList.add(ROLES_OPEN)
    openRef.current = id
    pendingRef.current = { kind, id, at }
    // The root class above changes the layout at once. Committing with it keeps a frame from drawing in between.
    flushSync(() => setOpenId(id))
  }, [titleOf])

  /**
   * The scroll offset a close of `id` lands at, read while the home page is laid out: where the journey was opened
   * from, or the offset that centres the role's row.
   */
  const landingOf = useCallback((id: string) => {
    const origin = originRef.current
    if (origin?.id === id && origin.width === window.innerWidth && origin.height === window.innerHeight) return origin.y
    const row = rowOf(id)
    if (!row) return 0
    const y = row.getBoundingClientRect().top + window.scrollY + row.offsetHeight / 2 - window.innerHeight / 2
    return Math.min(Math.max(0, y), document.documentElement.scrollHeight - window.innerHeight)
  }, [])

  /**
   * Fades the page out under `fade` for `wait` milliseconds, then runs `change`. The page is held still from the
   * start until `settle` milliseconds after the change.
   */
  const move = useCallback((fade: string, wait: number, settle: number, change: () => void) => {
    movingRef.current = true
    const root = document.documentElement
    const lenis = lenisRef.current
    lenis?.stop()
    const reduced = prefersReduced()
    if (!reduced) root.classList.add(fade)
    window.setTimeout(() => {
      root.classList.remove(fade)
      change()
      window.setTimeout(() => {
        root.classList.remove(ROLES_ARRIVING)
        movingRef.current = false
        backPendingRef.current = false
        lenis?.start()
        const queued = queuedRef.current
        queuedRef.current = null
        if (leaveNextRef.current) {
          leaveNextRef.current = false
          leaveRef.current()
        } else queued?.()
      }, reduced ? 0 : settle)
    }, reduced ? 0 : wait)
  }, [])

  const leave = useCallback(() => {
    const id = openRef.current
    if (!id) return
    if (movingRef.current) {
      leaveNextRef.current = true
      return
    }
    const root = document.documentElement
    // Lay the home page out for a moment, so the stage can aim the world at its row before the page changes. Both
    // layouts happen within this task, and no frame shows the first.
    let wait = 0
    if (!prefersReduced()) {
      const { scrollY } = window
      root.classList.remove(ROLES_OPEN)
      wait = onLeave({ kind: 'close', id, landing: landingOf(id) })
      root.classList.add(ROLES_OPEN)
      if (window.scrollY !== scrollY) window.scrollTo({ top: scrollY, behavior: 'instant' })
    }
    move(ROLES_LEAVING, wait, FLIGHT_MS - wait, () => {
      if (titleRef.current) document.title = titleRef.current
      root.classList.remove(ROLES_OPEN)
      if (!prefersReduced()) root.classList.add(ROLES_ARRIVING)
      openRef.current = null
      pendingRef.current = { kind: 'close', id }
      flushSync(() => setOpenId(null))
    })
  }, [move, onLeave, landingOf])

  useEffect(() => { leaveRef.current = leave }, [leave])

  /** Fades the home page out and opens `id`, whose history entry is already current. */
  const depart = useCallback((id: string) => {
    originRef.current = rowOnScreen(id) ? { id, y: window.scrollY, width: window.innerWidth, height: window.innerHeight } : null
    // Set before the page changes, so a Back during the fade is seen as a close.
    openRef.current = id
    const wait = prefersReduced() ? 0 : onLeave({ kind: 'open', id, landing: window.scrollY })
    move(ROLES_DEPARTING, wait, FLIGHT_MS - wait, () => enter(id, 'open'))
  }, [move, enter, onLeave])

  const open = useCallback(function openRole(id: string) {
    if (openRef.current) return
    if (movingRef.current) {
      queuedRef.current = () => openRole(id)
      return
    }
    window.history.scrollRestoration = 'manual'
    window.history.pushState({ role: id }, '', journeyPath(id))
    pushedRef.current = true
    depart(id)
  }, [depart])

  const switchTo = useCallback(function switchRole(id: string, at: 'start' | 'end' = 'start') {
    if (!openRef.current || openRef.current === id) return
    if (movingRef.current) {
      queuedRef.current = () => switchRole(id, at)
      return
    }
    move(ROLES_LEAVING, prefersReduced() ? 0 : onLeave({ kind: 'switch' }), FORM_MS * 0.6, () => {
      // After a Back during the leave, the current entry is the home page's and keeps its address.
      if (!leaveNextRef.current) window.history.replaceState({ role: id }, '', journeyPath(id))
      enter(id, 'switch', at)
    })
  }, [move, enter, onLeave])

  const back = useCallback(() => {
    if (!openRef.current || backPendingRef.current) return
    if (pushedRef.current) {
      backPendingRef.current = true
      window.history.back()
      return
    }
    window.history.replaceState(null, '', '/')
    leave()
  }, [leave])

  useEffect(() => {
    const onPop = () => {
      const at = journeyAt(window.location.pathname, ids)
      if (at && !openRef.current) {
        pushedRef.current = true
        depart(at)
      } else if (!at && openRef.current) {
        pushedRef.current = false
        leave()
      }
    }
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape' && openRef.current) back() }
    window.addEventListener('popstate', onPop)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('popstate', onPop)
      window.removeEventListener('keydown', onKey)
    }
  }, [ids, depart, leave, back])

  // Scrolling on past a journey's end moves to the next role, and past the last role's end returns home. Scrolling
  // back up past a journey's start moves to the previous role, and the first role has none.
  const nextId = openId ? ids[ids.indexOf(openId) + 1] ?? null : null
  const prevId = openId ? ids[ids.indexOf(openId) - 1] ?? null : null
  const advance = useCallback(() => {
    if (nextId) switchTo(nextId)
    else back()
  }, [nextId, switchTo, back])
  const retreat = useCallback(() => { if (prevId) switchTo(prevId, 'end') }, [prevId, switchTo])
  const blocked = useCallback(() => movingRef.current || backPendingRef.current, [])
  useReturnAtEnd(openId !== null, advance, returnRef, blocked)
  useReturnAtEnd(prevId !== null, retreat, startRef, blocked, 'start')

  // A direct load of a role's path opens its journey before the first paint.
  useLayoutEffect(() => {
    if (!openRef.current) return
    titleRef.current = document.title
    document.title = titleOf(openRef.current)
    document.documentElement.classList.add(ROLES_OPEN)
    pendingRef.current = { kind: 'open', id: openRef.current }
    return () => document.documentElement.classList.remove(ROLES_OPEN)
  }, [titleOf])

  // After a change commits, scroll to the journey's start (its end after a move back up), or to where a close lands.
  // onSettled runs in the same frame, before any frame draws with the old layout.
  useLayoutEffect(() => {
    const pending = pendingRef.current
    if (!pending) return
    pendingRef.current = null
    let y = 0
    if (pending.kind === 'close') {
      y = landingOf(pending.id)
    } else {
      const track = trackRef.current
      if (track) {
        y = track.getBoundingClientRect().top + window.scrollY
        if (pending.at === 'end') y += Math.max(0, track.offsetHeight - window.innerHeight)
      }
    }
    const lenis = lenisRef.current
    if (lenis) {
      lenis.resize()
      lenis.scrollTo(y, { immediate: true, force: true })
    } else window.scrollTo({ top: y, behavior: 'instant' })
    onSettled(pending)
    // Scroll anchoring can still move the window as the restored sections settle, after Lenis's own jump. Lenis
    // takes the window's offset a frame later, so the next wheel ease does not jump by the difference.
    const resync = requestAnimationFrame(() => {
      const live = lenisRef.current
      if (live && Math.abs(live.animatedScroll - window.scrollY) > 0.5) live.scrollTo(window.scrollY, { immediate: true, force: true })
    })
    return () => cancelAnimationFrame(resync)
  }, [openId, trackRef, onSettled, landingOf])

  return { openId, nextId, prevId, open, switchTo, back, returnRef, startRef }
}
