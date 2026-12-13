import { useRef, useState, useEffect, useCallback } from 'react'
import { m, AnimatePresence, useInView } from 'framer-motion'
import useIsPhone from '../../hooks/useIsPhone'
import {
  createConstellationStar,
  isStarMessageAllowed,
  saveModeratedStarMessage,
  updateConstellationStar,
} from './constellationApi'
import { TOOLTIP_LIFT_PX, drawSky } from './drawSky'
import EntranceFlightOverlay from './EntranceFlightOverlay'
import { createPositionSync, type PositionSync } from './positionSync'
import {
  clearStarAnimation,
  createSkyScene,
  findStarAt,
  getRenderPosition,
  migrateMotionIdentity,
  pushEffect,
  startRemoteMotion,
} from './skyScene'
import {
  getSessionSecret,
  readCachedMergeCount,
  readCachedStars,
  readCachedTotal,
  writeCachedMergeCount,
  writeCachedStars,
  writeCachedTotal,
} from './skyStorage'
import {
  MEGA_STAR_COUNT,
  MERGE_THRESHOLD,
  PAGE_VISIT_ID,
  clamp01,
  findOpenSpawnPoint,
  getDisplayedTotal,
  getFallbackMergeCount,
  getMotionKey,
  getVisitStar,
  normalizeStar,
  parseFiniteNumber,
  reconcilePendingPatch,
  type EditableStarPatch,
  type Star,
} from './star'
import {
  createStarStore,
  findStarPosition,
  insertStar,
  removeStarAt,
  replaceStarAt,
  replaceStarList,
} from './starStore'

const COLORS = [
  { value: '#00ffff', label: 'Cyan' },
  { value: '#ff00ff', label: 'Magenta' },
  { value: '#00ff41', label: 'Green' },
  { value: '#ffcc00', label: 'Yellow' },
  { value: '#ff3366', label: 'Red' },
]

// A blocked connection retries without reporting an error, so the sky is
// labelled offline after this long without a first sync.
const CONNECTION_STALL_TIMEOUT_MS = 8000
const CACHE_WRITE_DELAY_MS = 500
// A press picks the star up only within this distance of it. Touch gets a
// wider target.
const GRAB_RADIUS_MOUSE_PX = 24
const GRAB_RADIUS_TOUCH_PX = 36
// Two taps within this time and distance send the star gliding to that point.
const DOUBLE_TAP_WINDOW_MS = 350
const DOUBLE_TAP_RADIUS_PX = 40
const SPAWN_FLIGHT_DURATION_MS = 1000
// How long star creation waits for anonymous sign-in. Without a uid the star
// has no ownerUid, and its positions go through the API for this visit.
const OWNER_UID_WAIT_MS = 2500
// Repaint interval for the idle twinkle, about 11 fps. The paint loop runs at
// the full frame rate while anything moves.
const TWINKLE_INTERVAL_MS = 90
// How long the tooltip stays after the pointer leaves the canvas.
const TOOLTIP_HIDE_DELAY_MS = 600

// Kept outside the component so a StrictMode remount does not place a second
// visit star.
let pageVisitStarStarted = false

function escapeHtml(text: string): string {
  const el = document.createElement('span')
  el.textContent = text
  return el.innerHTML
}

export default function Constellation() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const tooltipRef = useRef<HTMLDivElement>(null)
  const messageInputRef = useRef<HTMLInputElement>(null)

  // The stars and their animation state are mutable objects in refs. They
  // change on every realtime event and pointer move, and the canvas is painted
  // from them directly, so none of it goes through React state.
  const storeRef = useRef(createStarStore())
  const sceneRef = useRef(createSkyScene())
  const positionSyncRef = useRef<PositionSync | null>(null)
  const drawRequestRef = useRef<number | null>(null)

  // Realtime sync
  const liveStarKeysRef = useRef(new Set<string>())
  const initialSyncDoneRef = useRef(false)
  const localFallbackRef = useRef(false)
  const metadataTotalRef = useRef<number | null>(null)
  const metadataUnavailableRef = useRef(false)
  const derivedSyncScheduledRef = useRef(false)
  // Edits to the visit star that the server has not echoed yet.
  const pendingVisitPatchRef = useRef<EditableStarPatch>({})
  const ownerUidPromiseRef = useRef<Promise<string | null> | null>(null)
  const cacheWriteTimeoutRef = useRef<number | null>(null)
  const pendingCacheRef = useRef<{ stars: Star[]; total: number } | null>(null)

  // Pointer input
  const tooltipTimeout = useRef<number | null>(null)
  const grabOffsetRef = useRef({ dx: 0, dy: 0 })
  const lastTapRef = useRef<{ time: number; x: number; y: number } | null>(null)

  // Start each visitor on a random colour, so new stars are spread across the
  // palette.
  const [selectedColor, setSelectedColor] = useState(
    () => COLORS[Math.floor(Math.random() * COLORS.length)].value,
  )
  const [message, setMessage] = useState('')
  const [isEditingMessage, setIsEditingMessage] = useState(false)
  const [hasSavedMessage, setHasSavedMessage] = useState(false)
  const [totalStarsEver, setTotalStarsEver] = useState(0)
  const [starsSinceMerge, setStarsSinceMerge] = useState(0)
  const [mergeCount, setMergeCount] = useState(0)
  const [isDraggingVisitStar, setIsDraggingVisitStar] = useState(false)
  // Mounts the full-viewport overlay canvas while the entrance flight runs.
  const [entranceFlightActive, setEntranceFlightActive] = useState(false)
  const [filterError, setFilterError] = useState(false)
  const [saveError, setSaveError] = useState(false)
  const [isModeratingMessage, setIsModeratingMessage] = useState(false)
  const [hasVisitStar, setHasVisitStar] = useState(false)
  const [accessibleMessages, setAccessibleMessages] = useState<string[]>([])
  const [connectionStatus, setConnectionStatus] = useState<'syncing' | 'live' | 'offline'>('syncing')
  const isPhone = useIsPhone()

  const sectionRef = useRef<HTMLElement>(null)
  const inView = useInView(sectionRef, { once: true, margin: '-50px' })
  // The sky observes its own container. If it shared the header's observer, a
  // layout shift from lazily mounted sections (a deep link to #constellation,
  // for example) could leave the header short of its threshold and the canvas
  // hidden.
  const skyInView = useInView(containerRef, { once: true })

  // The star already exists when the form appears, so the message field is
  // read-only until the visitor chooses to edit it.
  const isMessageLocked = !isEditingMessage

  const syncAccessibleMessages = useCallback((stars: Star[]) => {
    const nextMessages = stars
      .filter(star => star.message?.trim())
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, 40)
      .map(star => star.isMega
        ? `${star.message} (${star.mergedCount || 0} merged stars)`
        : star.message.trim())

    setAccessibleMessages(current => (
      current.length === nextMessages.length &&
      current.every((item, index) => item === nextMessages[index])
        ? current
        : nextMessages
    ))
  }, [])

  const syncTooltip = useCallback((star: Star | null) => {
    const tooltip = tooltipRef.current
    const container = containerRef.current
    if (!tooltip || !container || !star || (!star.message && !star.isMega)) {
      tooltip?.classList.remove('is-visible')
      return
    }

    if (star.isMega) {
      tooltip.innerHTML = `${star.message ? `"${escapeHtml(star.message)}" ` : ''}<span class="constellation__tooltip-count">(${Number(star.mergedCount) || 0} stars)</span>`
    } else {
      tooltip.textContent = star.message
    }

    const rect = container.getBoundingClientRect()
    const point = getRenderPosition(sceneRef.current, star, performance.now())
    tooltip.style.left = `${point.x * rect.width}px`
    tooltip.style.top = `${point.y * rect.height - TOOLTIP_LIFT_PX}px`
    tooltip.classList.add('is-visible')
  }, [])

  // Coalesce pointer, resize, and realtime updates into one paint per frame.
  // The loop keeps requesting frames while drawSky reports motion.
  const requestDraw = useCallback(() => {
    if (drawRequestRef.current !== null) return
    const paint = (timestamp: number) => {
      drawRequestRef.current = null
      const container = containerRef.current
      const ctx = canvasRef.current?.getContext('2d')
      if (!container || !ctx) return
      const rect = container.getBoundingClientRect()
      const isAnimating = drawSky(
        ctx,
        rect.width,
        rect.height,
        timestamp,
        storeRef.current.stars,
        sceneRef.current,
        tooltipRef.current,
      )
      if (isAnimating) drawRequestRef.current = window.requestAnimationFrame(paint)
    }
    drawRequestRef.current = window.requestAnimationFrame(paint)
  }, [])

  const getPositionSync = useCallback(() => {
    positionSyncRef.current ??= createPositionSync({
      getStar: () => sceneRef.current.visitStar,
      isOffline: () => localFallbackRef.current,
      sendViaApi: (starKey, patch) => updateConstellationStar({
        starKey,
        sessionSecret: getSessionSecret(),
        patch,
      }),
    })
    return positionSyncRef.current
  }, [])

  const flushCachedSnapshot = useCallback(() => {
    cacheWriteTimeoutRef.current = null
    const pending = pendingCacheRef.current
    pendingCacheRef.current = null
    if (!pending) return
    writeCachedStars(pending.stars)
    writeCachedTotal(pending.total)
  }, [])

  const scheduleCachedSnapshot = useCallback((stars: Star[], total: number) => {
    pendingCacheRef.current = { stars, total }
    if (cacheWriteTimeoutRef.current !== null) return
    cacheWriteTimeoutRef.current = window.setTimeout(flushCachedSnapshot, CACHE_WRITE_DELAY_MS)
  }, [flushCachedSnapshot])

  const flushDerivedState = useCallback(() => {
    derivedSyncScheduledRef.current = false
    const store = storeRef.current
    const total = getDisplayedTotal(store.totalCount, metadataTotalRef.current)
    setStarsSinceMerge(store.regularCount)
    setTotalStarsEver(total)
    if (store.messagesDirty) {
      store.messagesDirty = false
      syncAccessibleMessages(store.stars)
    }
    scheduleCachedSnapshot(store.stars, total)
  }, [scheduleCachedSnapshot, syncAccessibleMessages])

  // One server update can arrive as a burst of child events (a merge replaces
  // every star), so the counters and the screen-reader list update once per
  // burst.
  const scheduleDerivedSync = useCallback(() => {
    if (derivedSyncScheduledRef.current) return
    derivedSyncScheduledRef.current = true
    queueMicrotask(flushDerivedState)
  }, [flushDerivedState])

  // Stop the entrance flight or glide when the visitor takes direct control of
  // the star.
  const cancelVisitStarAnimations = useCallback(() => {
    const scene = sceneRef.current
    scene.awaitingEntrance = false
    scene.flight = null
    setEntranceFlightActive(false)
    const motionKey = scene.visitStar ? getMotionKey(scene.visitStar) : null
    if (motionKey) scene.motions.delete(motionKey)
  }, [])

  const loadLocalState = useCallback(() => {
    const store = storeRef.current
    const scene = sceneRef.current
    let stars = readCachedStars()
    // Keep this page's optimistic star. It exists only in memory until its
    // create request succeeds.
    const pendingVisitStar = scene.visitStar
    if (pendingVisitStar && !getVisitStar(stars, pendingVisitStar)) {
      stars = [...stars, pendingVisitStar]
    }
    replaceStarList(store, stars)
    scene.visitStar = getVisitStar(store.stars, scene.visitStar)
    setHasVisitStar(Boolean(scene.visitStar))
    syncAccessibleMessages(store.stars)
    store.messagesDirty = false

    setStarsSinceMerge(store.regularCount)

    const savedTotal = readCachedTotal()
    const displayTotal = getDisplayedTotal(store.totalCount, savedTotal)
    setTotalStarsEver(displayTotal)
    if (savedTotal == null || displayTotal > savedTotal) writeCachedTotal(displayTotal)

    setMergeCount(
      readCachedMergeCount() ?? getFallbackMergeCount(store.stars, store.totalCount),
    )

    requestDraw()
  }, [requestDraw, syncAccessibleMessages])

  const activateLocalFallback = useCallback(() => {
    if (localFallbackRef.current) return
    localFallbackRef.current = true
    setConnectionStatus('offline')
    loadLocalState()
    writeCachedStars(storeRef.current.stars)
  }, [loadLocalState])

  // The keyed visit star replaces the optimistic one. It comes from the create
  // response or the realtime event, whichever arrives first, and both call this.
  // A running flight or glide moves to the database key.
  const adoptKeyedVisitStar = useCallback((key: string, star: Star) => {
    const store = storeRef.current
    const scene = sceneRef.current
    migrateMotionIdentity(scene, PAGE_VISIT_ID, key)
    const optimistic = store.stars.findIndex(
      entry => !entry.key && entry.visitId === PAGE_VISIT_ID,
    )
    if (optimistic >= 0) removeStarAt(store, optimistic)

    const position = store.indexByKey.get(key)
    if (position === undefined) insertStar(store, star)
    else replaceStarAt(store, position, star)
    scene.visitStar = star
    setHasVisitStar(true)
  }, [])

  const applyVisitStarPatchLocally = useCallback((patch: EditableStarPatch) => {
    const store = storeRef.current
    const scene = sceneRef.current
    const targetStar = scene.visitStar
    if (!targetStar) return

    pendingVisitPatchRef.current = {
      ...pendingVisitPatchRef.current,
      ...patch,
    }

    const position = findStarPosition(store, targetStar)
    let updatedStar: Star
    if (position >= 0 && store.stars[position]) {
      updatedStar = { ...store.stars[position], ...patch }
      replaceStarAt(store, position, updatedStar)
    } else {
      updatedStar = { ...targetStar, ...patch }
      insertStar(store, updatedStar)
      setHasVisitStar(true)
    }

    scene.visitStar = updatedStar
    if (localFallbackRef.current) writeCachedStars(store.stars)
    scheduleDerivedSync()
    requestDraw()
  }, [requestDraw, scheduleDerivedSync])

  // The caller has already applied the colour locally. A failed request leaves
  // the server one edit behind and says nothing about the realtime connection,
  // so the sky is not switched to the offline view.
  const saveColor = useCallback((color: string) => {
    const star = sceneRef.current.visitStar
    if (!star?.key || localFallbackRef.current) return
    void updateConstellationStar({
      starKey: star.key,
      sessionSecret: getSessionSecret(),
      patch: { color },
    })
  }, [])

  // Realtime handlers

  const upsertRemoteStar = useCallback((key: string, raw: unknown) => {
    const incoming = normalizeStar(key, raw)
    if (!incoming) return
    const store = storeRef.current
    const scene = sceneRef.current
    liveStarKeysRef.current.add(key)

    let next = incoming
    if (incoming.visitId === PAGE_VISIT_ID) {
      const reconciled = reconcilePendingPatch(incoming, pendingVisitPatchRef.current)
      pendingVisitPatchRef.current = reconciled.unresolved
      next = reconciled.star
      adoptKeyedVisitStar(key, next)
    } else {
      const position = store.indexByKey.get(key)
      if (position === undefined) {
        insertStar(store, next)
        // Mark a star that another visitor has just placed. Stars from the
        // initial sync get no effect, since there can be hundreds of them.
        if (initialSyncDoneRef.current) pushEffect(scene, 'pop', next.x, next.y, next.color)
      } else {
        const previous = replaceStarAt(store, position, next)
        if (previous && (previous.x !== next.x || previous.y !== next.y)) {
          startRemoteMotion(scene, key, previous, next, performance.now())
        }
      }
    }

    if (scene.hovered?.key === key) {
      scene.hovered = next
      syncTooltip(next)
    }

    scheduleDerivedSync()
    requestDraw()
  }, [adoptKeyedVisitStar, requestDraw, scheduleDerivedSync, syncTooltip])

  const removeRemoteStar = useCallback((key: string) => {
    const store = storeRef.current
    const scene = sceneRef.current
    liveStarKeysRef.current.delete(key)
    const position = store.indexByKey.get(key)
    if (position === undefined) return
    removeStarAt(store, position)
    clearStarAnimation(scene, key)

    if (scene.visitStar?.key === key) {
      scene.visitStar = null
      pendingVisitPatchRef.current = {}
      setHasVisitStar(false)
    }
    if (scene.hovered?.key === key) {
      scene.hovered = null
      syncTooltip(null)
    }

    scheduleDerivedSync()
    requestDraw()
  }, [requestDraw, scheduleDerivedSync, syncTooltip])

  // Show the cached sky, then load Firebase and subscribe. Firebase is imported
  // dynamically, so it stays out of the initial bundle and the section renders
  // without waiting for it.
  useEffect(() => {
    const store = storeRef.current
    const scene = sceneRef.current
    let disposed = false
    let unsubscribe: (() => void) | null = null

    loadLocalState()

    // The cached sky stays interactive while this timer runs.
    const stallTimeout = window.setTimeout(
      activateLocalFallback,
      CONNECTION_STALL_TIMEOUT_MS,
    )

    const handleMetadataFailure = () => {
      metadataUnavailableRef.current = true
      if (metadataTotalRef.current == null) {
        setTotalStarsEver(store.totalCount)
        setMergeCount(getFallbackMergeCount(store.stars, store.totalCount))
      }
    }

    // Anonymous sign-in and the direct-write module load alongside the
    // subscription. Star creation waits briefly for the uid, so the new star
    // records it as ownerUid and can take direct position writes.
    ownerUidPromiseRef.current ??= import('./constellationDirectWrite')
      .then(async module => {
        const uid = await module.ensureAnonymousUid()
        if (uid) getPositionSync().enableDirectWrites(uid, module.writeStarPosition)
        return uid
      })
      .catch(() => null)

    const connect = async () => {
      try {
        const { subscribeToConstellation } = await import('./constellationRealtime')
        if (disposed) return

        unsubscribe = subscribeToConstellation({
          onStarUpdate: (key, value) => {
            if (disposed) return
            upsertRemoteStar(key, value)
          },
          onStarRemoved: key => {
            if (disposed) return
            removeRemoteStar(key)
          },
          onStarsSynced: isInitial => {
            if (disposed) return
            window.clearTimeout(stallTimeout)
            localFallbackRef.current = false
            setConnectionStatus('live')
            initialSyncDoneRef.current = true

            if (isInitial) {
              // A cached star that was merged away while this browser was
              // closed never gets a child_removed event. Drop such stars now
              // that the first sync has delivered every live key.
              const liveKeys = liveStarKeysRef.current
              const pruned = store.stars.filter(star => (
                star.key ? liveKeys.has(star.key) : star.visitId === PAGE_VISIT_ID
              ))
              if (pruned.length !== store.stars.length) {
                replaceStarList(store, pruned)
                scene.visitStar = getVisitStar(store.stars, scene.visitStar)
                setHasVisitStar(Boolean(scene.visitStar))
              }
            }

            if (metadataTotalRef.current == null && metadataUnavailableRef.current) {
              const fallbackMergeCount = getFallbackMergeCount(store.stars, store.totalCount)
              setMergeCount(fallbackMergeCount)
              writeCachedMergeCount(fallbackMergeCount)
            }

            getPositionSync().drain()
            scheduleDerivedSync()
            requestDraw()
          },
          onMetadata: value => {
            if (disposed) return
            const data = value as Record<string, unknown> | null
            metadataUnavailableRef.current = false
            if (!data) return

            const metadataTotal = parseFiniteNumber(data.totalStarsEver)
            if (metadataTotal != null) {
              metadataTotalRef.current = metadataTotal
              const total = getDisplayedTotal(store.totalCount, metadataTotal)
              setTotalStarsEver(total)
              writeCachedTotal(total)
            }
            const nextMergeCount = parseFiniteNumber(data.mergeCount)
            if (nextMergeCount != null) {
              setMergeCount(nextMergeCount)
              writeCachedMergeCount(nextMergeCount)
            }
          },
          onStarsError: activateLocalFallback,
          onMetadataError: handleMetadataFailure,
        })

        if (!unsubscribe) {
          window.clearTimeout(stallTimeout)
          activateLocalFallback()
        }
      } catch {
        window.clearTimeout(stallTimeout)
        activateLocalFallback()
      }
    }

    void connect()

    return () => {
      disposed = true
      window.clearTimeout(stallTimeout)
      unsubscribe?.()
    }
  }, [
    activateLocalFallback,
    getPositionSync,
    loadLocalState,
    removeRemoteStar,
    requestDraw,
    scheduleDerivedSync,
    upsertRemoteStar,
  ])

  // Size the canvas backing store to its container, at up to 2x pixel density.
  useEffect(() => {
    const canvas = canvasRef.current
    const container = containerRef.current
    if (!canvas || !container) return
    const resize = () => {
      const rect = container.getBoundingClientRect()
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      canvas.width = rect.width * dpr
      canvas.height = rect.height * dpr
      canvas.style.width = `${rect.width}px`
      canvas.style.height = `${rect.height}px`
      const ctx = canvas.getContext('2d')
      if (ctx) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.scale(dpr, dpr) }
      requestDraw()
    }
    resize()
    const resizeObserver = new ResizeObserver(resize)
    resizeObserver.observe(container)
    return () => resizeObserver.disconnect()
  }, [requestDraw])

  // Idle twinkle: request a repaint on an interval while the sky is on screen
  // and the tab is visible. Nothing runs when the sky is off screen, the tab
  // is hidden, or reduced motion is set.
  useEffect(() => {
    if (sceneRef.current.reducedMotion) return
    const container = containerRef.current
    if (!container) return

    let interval: number | null = null
    let onScreen = false
    const start = () => {
      if (interval === null && onScreen && !document.hidden) {
        interval = window.setInterval(requestDraw, TWINKLE_INTERVAL_MS)
      }
    }
    const stop = () => {
      if (interval !== null) {
        window.clearInterval(interval)
        interval = null
      }
    }
    const observer = new IntersectionObserver(entries => {
      onScreen = entries[0]?.isIntersecting ?? false
      if (onScreen) start()
      else stop()
    }, { rootMargin: '60px' })
    observer.observe(container)
    const handleVisibility = () => {
      if (document.hidden) stop()
      else start()
    }
    document.addEventListener('visibilitychange', handleVisibility)
    return () => {
      stop()
      observer.disconnect()
      document.removeEventListener('visibilitychange', handleVisibility)
    }
  }, [requestDraw])

  // Show the star before any network work, so the visitor can drag it,
  // recolour it, and give it a message on a slow connection. Then create it on
  // the server and send the edits made in the meantime. Does nothing when this
  // page's star already exists.
  const createVisitStar = useCallback(() => {
    const store = storeRef.current
    const scene = sceneRef.current
    if (scene.visitStar) return
    const spawnPoint = findOpenSpawnPoint(store.stars)
    const newStar: Star = {
      x: spawnPoint.x,
      y: spawnPoint.y,
      color: selectedColor,
      message: '',
      timestamp: Date.now(),
      visitId: PAGE_VISIT_ID,
    }
    scene.visitStar = newStar
    insertStar(store, newStar)
    setHasVisitStar(true)
    scheduleDerivedSync()
    requestDraw()
    // Keep the star hidden until the sky scrolls into view, then fly it in.
    if (!scene.reducedMotion) scene.awaitingEntrance = true

    void (async () => {
      const ownerUid = await Promise.race([
        ownerUidPromiseRef.current,
        new Promise<null>(resolve => {
          window.setTimeout(() => resolve(null), OWNER_UID_WAIT_MS)
        }),
      ])

      const created = await createConstellationStar({
        sessionSecret: getSessionSecret(),
        visitId: PAGE_VISIT_ID,
        x: newStar.x,
        y: newStar.y,
        color: newStar.color,
        ownerUid: ownerUid ?? undefined,
      })

      if (!created) {
        if (localFallbackRef.current) writeCachedStars(store.stars)
        return
      }

      const pendingPatch = pendingVisitPatchRef.current
      adoptKeyedVisitStar(created.key, {
        ...(normalizeStar(created.key, created.star) ?? newStar),
        ...pendingPatch,
        key: created.key,
      })
      if (localFallbackRef.current) writeCachedStars(store.stars)

      // Send the edits made while the star had no key.
      if (pendingPatch.color !== undefined && pendingPatch.color !== created.star.color) {
        saveColor(pendingPatch.color)
      }
      if (pendingPatch.message !== undefined && pendingPatch.message !== created.star.message) {
        void saveModeratedStarMessage({
          starKey: created.key,
          sessionSecret: getSessionSecret(),
          message: pendingPatch.message,
        }).then(result => {
          if (result !== 'saved') setSaveError(true)
        })
      }
      getPositionSync().drain()
      scheduleDerivedSync()
      requestDraw()
    })()
  }, [
    adoptKeyedVisitStar,
    getPositionSync,
    requestDraw,
    saveColor,
    scheduleDerivedSync,
    selectedColor,
  ])

  // Each page visit places one star automatically. The message is an edit to
  // that star.
  useEffect(() => {
    if (pageVisitStarStarted) return
    pageVisitStarStarted = true
    createVisitStar()
  }, [createVisitStar])

  const startSpawnFlight = useCallback(() => {
    const scene = sceneRef.current
    scene.awaitingEntrance = false
    const star = scene.visitStar
    const motionKey = star ? getMotionKey(star) : null
    if (!star || !motionKey || scene.reducedMotion) {
      requestDraw()
      return
    }
    // Start just beyond the top-right corner of the viewport.
    scene.flight = {
      motionKey,
      fromX: window.innerWidth + 80,
      fromY: -80,
      startedAt: 0,
      duration: SPAWN_FLIGHT_DURATION_MS,
    }
    setEntranceFlightActive(true)
    requestDraw()
  }, [requestDraw])

  // Hand the star to the sky canvas, with a shockwave if it landed.
  const finishSpawnFlight = useCallback((landed: boolean) => {
    const scene = sceneRef.current
    scene.flight = null
    setEntranceFlightActive(false)
    const star = scene.visitStar
    if (landed && star) pushEffect(scene, 'shockwave', star.x, star.y, star.color)
    requestDraw()
  }, [requestDraw])

  // Start the entrance once the sky is in view and the star exists, so the
  // visitor sees it arrive.
  useEffect(() => {
    if (!skyInView || !hasVisitStar) return
    if (!sceneRef.current.awaitingEntrance) return
    startSpawnFlight()
  }, [skyInView, hasVisitStar, startSpawnFlight])

  // Pointer and keyboard input

  /** Convert a client position to sky coordinates, clamped to 0..1. */
  const getCanvasPoint = useCallback((clientX: number, clientY: number) => {
    const canvas = canvasRef.current
    if (!canvas) return null
    const rect = canvas.getBoundingClientRect()
    return {
      x: clamp01((clientX - rect.left) / rect.width),
      y: clamp01((clientY - rect.top) / rect.height),
    }
  }, [])

  // Double-click or double-tap on open sky. The star's data moves at once and
  // syncs, and only the drawing is tweened. The star lands with a pulse.
  const flyVisitStarTo = useCallback((clientX: number, clientY: number) => {
    const scene = sceneRef.current
    const point = getCanvasPoint(clientX, clientY)
    const star = scene.visitStar
    if (!point || !star) return
    const from = getRenderPosition(scene, star, performance.now())
    cancelVisitStarAnimations()
    applyVisitStarPatchLocally(point)
    getPositionSync().queue(point)

    const motionKey = getMotionKey(star)
    if (!scene.reducedMotion && motionKey) {
      const distance = Math.hypot(point.x - from.x, point.y - from.y)
      scene.motions.set(motionKey, {
        fromX: from.x,
        fromY: from.y,
        toX: point.x,
        toY: point.y,
        startedAt: performance.now(),
        // From 260 ms for a short hop up to 650 ms across the sky.
        duration: Math.min(650, Math.max(260, distance * 900)),
        landPulse: true,
      })
    }
    requestDraw()
  }, [
    applyVisitStarPatchLocally,
    cancelVisitStarAnimations,
    getCanvasPoint,
    getPositionSync,
    requestDraw,
  ])

  const endDrag = useCallback((e: React.PointerEvent<HTMLCanvasElement>, emitPulse: boolean) => {
    const scene = sceneRef.current
    scene.dragging = false
    setIsDraggingVisitStar(false)
    getPositionSync().flush()
    if (emitPulse) {
      const star = scene.visitStar
      if (star) pushEffect(scene, 'pulse', star.x, star.y, star.color)
    }
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
    requestDraw()
  }, [getPositionSync, requestDraw])

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return
    const scene = sceneRef.current
    const star = scene.visitStar
    const canvas = canvasRef.current
    if (!star || !canvas || scene.awaitingEntrance || scene.flight) return
    const point = getCanvasPoint(e.clientX, e.clientY)
    if (!point) return

    // Only a press on or near the star picks it up. A press anywhere else is a
    // tap, which pointerup checks for a double tap.
    const rect = canvas.getBoundingClientRect()
    const renderPoint = getRenderPosition(scene, star, performance.now())
    const distancePx = Math.hypot(
      (point.x - renderPoint.x) * rect.width,
      (point.y - renderPoint.y) * rect.height,
    )
    const grabRadius = e.pointerType === 'touch' ? GRAB_RADIUS_TOUCH_PX : GRAB_RADIUS_MOUSE_PX
    if (distancePx > grabRadius) return

    e.preventDefault()
    cancelVisitStarAnimations()
    // Keep the offset between the pointer and the star's centre, so the star
    // does not jump to centre itself on the pointer.
    const heldPoint = { x: clamp01(renderPoint.x), y: clamp01(renderPoint.y) }
    grabOffsetRef.current = {
      dx: heldPoint.x - point.x,
      dy: heldPoint.y - point.y,
    }
    applyVisitStarPatchLocally(heldPoint)
    getPositionSync().queue(heldPoint)
    scene.dragging = true
    setIsDraggingVisitStar(true)
    e.currentTarget.setPointerCapture(e.pointerId)
    requestDraw()
  }

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const scene = sceneRef.current
    if (!scene.dragging) return
    e.preventDefault()
    const point = getCanvasPoint(e.clientX, e.clientY)
    if (!point || !scene.visitStar) return

    const patch = {
      x: clamp01(point.x + grabOffsetRef.current.dx),
      y: clamp01(point.y + grabOffsetRef.current.dy),
    }
    applyVisitStarPatchLocally(patch)
    getPositionSync().queue(patch)
  }

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const scene = sceneRef.current
    if (scene.dragging) {
      endDrag(e, true)
      return
    }

    if (e.button !== 0 || !scene.visitStar || scene.awaitingEntrance || scene.flight) {
      return
    }
    const now = performance.now()
    const lastTap = lastTapRef.current
    lastTapRef.current = { time: now, x: e.clientX, y: e.clientY }
    if (
      lastTap &&
      now - lastTap.time < DOUBLE_TAP_WINDOW_MS &&
      Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < DOUBLE_TAP_RADIUS_PX
    ) {
      lastTapRef.current = null
      flyVisitStarTo(e.clientX, e.clientY)
    }
  }

  // A cancelled gesture, such as the browser taking the touch for a scroll,
  // ends the drag without the release pulse.
  const handlePointerCancel = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!sceneRef.current.dragging) return
    endDrag(e, false)
  }

  const handleColorSelect = useCallback((color: string) => {
    setSelectedColor(color)
    if (!sceneRef.current.visitStar) return
    applyVisitStarPatchLocally({ color })
    saveColor(color)
  }, [applyVisitStarPatchLocally, saveColor])

  const handleCanvasKeyDown = useCallback((event: React.KeyboardEvent<HTMLCanvasElement>) => {
    const star = sceneRef.current.visitStar
    if (!star) return
    const step = event.shiftKey ? 0.05 : 0.015
    const directions: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    }
    const direction = directions[event.key]
    if (!direction) return
    event.preventDefault()
    // Cancel any entrance or glide first. The star is then drawn at its data
    // position, which the step starts from.
    cancelVisitStarAnimations()
    const patch = {
      x: clamp01(star.x + direction[0]),
      y: clamp01(star.y + direction[1]),
    }
    applyVisitStarPatchLocally(patch)
    getPositionSync().queue(patch)
  }, [applyVisitStarPatchLocally, cancelVisitStarAnimations, getPositionSync])

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current
    if (!canvas) return
    const rect = canvas.getBoundingClientRect()
    const mx = (e.clientX - rect.left) / rect.width
    const my = (e.clientY - rect.top) / rect.height

    if (tooltipTimeout.current) {
      clearTimeout(tooltipTimeout.current)
      tooltipTimeout.current = null
    }

    const scene = sceneRef.current
    const found = findStarAt(
      storeRef.current.stars,
      scene,
      mx,
      my,
      rect.width,
      rect.height,
      performance.now(),
    )
    if (found !== scene.hovered) {
      scene.hovered = found
      syncTooltip(found)
      requestDraw()
    }
  }

  const handleMouseLeave = () => {
    tooltipTimeout.current = window.setTimeout(() => {
      sceneRef.current.hovered = null
      tooltipRef.current?.classList.remove('is-visible')
      requestDraw()
    }, TOOLTIP_HIDE_DELAY_MS)
  }

  // Message editor

  const saveMessage = useCallback(async (nextMessage: string): Promise<boolean> => {
    const msg = nextMessage.trim()
    const targetStar = sceneRef.current.visitStar
    if (!targetStar) return false

    if (targetStar.key && !localFallbackRef.current) {
      const result = await saveModeratedStarMessage({
        starKey: targetStar.key,
        sessionSecret: getSessionSecret(),
        message: msg,
      })

      if (result === 'flagged') {
        setFilterError(true)
        setSaveError(false)
        return false
      }

      if (result === 'unavailable') {
        setFilterError(false)
        setSaveError(true)
        return false
      }

      setFilterError(false)
      setSaveError(false)
      applyVisitStarPatchLocally({ message: msg })
      return true
    }

    // Without a key or a live connection the message is kept locally, after
    // the same moderation check. A star that is still being created sends the
    // message once it has its key.
    if (msg && !(await isStarMessageAllowed(msg))) {
      setFilterError(true)
      return false
    }

    setFilterError(false)
    applyVisitStarPatchLocally({ message: msg })
    return true
  }, [applyVisitStarPatchLocally])

  const handleMessageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setMessage(e.target.value)
    setFilterError(false)
    setSaveError(false)
  }

  const submitMessage = useCallback(async () => {
    if (isModeratingMessage) return

    setIsModeratingMessage(true)
    try {
      const saved = await saveMessage(message)
      if (saved) {
        setIsEditingMessage(false)
        setHasSavedMessage(true)
      }
    } finally {
      setIsModeratingMessage(false)
    }
  }, [isModeratingMessage, message, saveMessage])

  const startEditing = useCallback(() => {
    setIsEditingMessage(true)
    setHasSavedMessage(false)
    window.requestAnimationFrame(() => messageInputRef.current?.focus())
  }, [])

  // Stop timers and the paint loop on unmount, and write the pending cache
  // snapshot so it is not lost.
  useEffect(() => {
    return () => {
      positionSyncRef.current?.cancel()
      if (cacheWriteTimeoutRef.current !== null) {
        window.clearTimeout(cacheWriteTimeoutRef.current)
        flushCachedSnapshot()
      }
      if (drawRequestRef.current !== null) {
        window.cancelAnimationFrame(drawRequestRef.current)
        drawRequestRef.current = null
      }
      if (tooltipTimeout.current !== null) {
        window.clearTimeout(tooltipTimeout.current)
        tooltipTimeout.current = null
      }
    }
  }, [flushCachedSnapshot])

  const messageButtonLabel = isEditingMessage
    ? 'Submit'
    : (message.trim() ? 'Edit' : 'Add')

  return (
    <>
      <m.header
        ref={sectionRef}
        className="section__header"
        initial={{ opacity: 0, y: 20 }}
        animate={inView ? { opacity: 1, y: 0 } : {}}
        transition={{ duration: 0.35 }}
      >
        <p className="section__eyebrow">
          <span className="section__eyebrow-icon">&#9670;</span>
          Collaborative
        </p>
        <h2>Leave Your Mark in the Constellation</h2>
      </m.header>

      <div className="constellation__stats">
        <span className="constellation__stat">
          <span className="constellation__stat-value">{starsSinceMerge}</span>
          <span className="constellation__stat-label">since last merge</span>
        </span>
        <span className="constellation__stat-divider">/</span>
        <span className="constellation__stat">
          <span className="constellation__stat-value">{totalStarsEver}</span>
          <span className="constellation__stat-label">total stars</span>
        </span>
        <span className="constellation__stat-divider">/</span>
        <span className="constellation__stat">
          <span className="constellation__stat-value">{mergeCount}</span>
          <span className="constellation__stat-label">merges</span>
        </span>
        {connectionStatus === 'syncing' && (
          <span className="constellation__syncing" role="status">
            <span className="constellation__syncing-dot" aria-hidden="true" />
            syncing live sky
          </span>
        )}
        {connectionStatus === 'offline' && (
          <span className="constellation__offline" role="status">
            <span className="constellation__offline-dot" aria-hidden="true" />
            offline view — live stars unavailable
          </span>
        )}
      </div>

      <p className="constellation__intro">
        Your star was added the moment this page loaded and is visible to
        everyone here right now. Grab it to drag it, double-{isPhone ? 'tap' : 'click'} open sky to send
        it flying there, recolor it, and add a message whenever you like.
        {' '}At {MERGE_THRESHOLD} regular stars, they merge into {MEGA_STAR_COUNT} mega stars at the densest areas.
      </p>

      <m.div
        className={`constellation is-${connectionStatus} ${isDraggingVisitStar ? 'is-dragging' : ''}`}
        ref={containerRef}
        initial={{ opacity: 0 }}
        animate={skyInView ? { opacity: 1 } : {}}
        transition={{ duration: 0.3, delay: 0.1 }}
      >
        <canvas
          ref={canvasRef}
          className="constellation__canvas"
          aria-label={hasVisitStar
            ? 'Constellation sky. Drag your star to move it, double-click or double-tap open sky to send it there, or use the arrow keys. Hold Shift for larger keyboard steps.'
            : 'Constellation sky. Your star is being placed automatically.'}
          tabIndex={0}
          data-cursor-drag
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerCancel}
          onContextMenu={e => e.preventDefault()}
          onKeyDown={handleCanvasKeyDown}
          onMouseMove={handleMouseMove}
          onMouseLeave={handleMouseLeave}
        />
        <div ref={tooltipRef} className="constellation__tooltip" />
      </m.div>

      <section className="sr-only" aria-label="Recent constellation messages">
        <h3>Recent constellation messages</h3>
        {accessibleMessages.length > 0 ? (
          <ul>{accessibleMessages.map((item, index) => <li key={`${item}-${index}`}>{item}</li>)}</ul>
        ) : (
          <p>No visitor messages have been added yet.</p>
        )}
      </section>

      <div className="constellation__editor">
        <div className="constellation__editor-header">
          <span className="constellation__editor-kicker">
            {hasVisitStar ? 'Your star is live' : 'Placing your star'}
          </span>
          <span className="constellation__editor-hint">
            {isPhone
              ? 'Drag your star, or double-tap the sky to send it there.'
              : 'Drag your star, double-click the sky to send it, arrow keys to nudge.'}
          </span>
        </div>

        <div className="constellation__controls" role="group" aria-label="Edit your star">
          <div
            className="constellation__color-picker"
            aria-label="Choose your star color"
          >
            {COLORS.map(c => (
              <button
                key={c.value}
                type="button"
                className={selectedColor === c.value ? 'active' : ''}
                style={{ '--btn-color': c.value } as React.CSSProperties}
                onClick={() => handleColorSelect(c.value)}
                disabled={!hasVisitStar}
                aria-label={c.label}
              />
            ))}
          </div>
          <div className="constellation__input-wrap">
            <div className="constellation__message-row">
              <input
                ref={messageInputRef}
                type="text"
                className={`constellation__message ${filterError || saveError ? 'is-error' : ''} ${isMessageLocked || isModeratingMessage ? 'is-submitted' : ''}`}
                placeholder={isMessageLocked && !message
                  ? 'No message yet — your star is already up'
                  : 'Add a message to your star'}
                aria-label="Message for your star"
                maxLength={50}
                value={message}
                readOnly={isMessageLocked || isModeratingMessage}
                onChange={handleMessageChange}
                onKeyDown={e => {
                  if (e.key === 'Enter' && isEditingMessage && !isModeratingMessage) {
                    e.preventDefault()
                    void submitMessage()
                  }
                }}
              />
              <m.button
                type="button"
                className={`constellation__msg-btn ${isEditingMessage ? 'constellation__msg-btn--submit' : 'constellation__msg-btn--edit'}`}
                onClick={isEditingMessage ? () => { void submitMessage() } : startEditing}
                disabled={!hasVisitStar || isModeratingMessage}
                whileTap={{ scale: 0.96 }}
                transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                aria-label={isModeratingMessage
                  ? 'Checking message'
                  : isEditingMessage
                    ? 'Submit your message'
                    : message.trim()
                      ? 'Edit your message'
                      : 'Add a message to your star'}
                aria-busy={isModeratingMessage}
              >
                <AnimatePresence mode="wait" initial={false}>
                  <m.span
                    key={messageButtonLabel}
                    className="constellation__msg-btn-label"
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                  >
                    {messageButtonLabel}
                  </m.span>
                </AnimatePresence>
              </m.button>
            </div>
            {/* role=status announces save and error feedback to screen readers. */}
            <div role="status" aria-live="polite">
              <AnimatePresence>
                {hasSavedMessage && !isEditingMessage && !filterError && (
                  <m.span
                    className="constellation__saved"
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.25 }}
                  >
                    &#10003; saved to your star
                  </m.span>
                )}
              </AnimatePresence>
              {filterError && (
                <span className="constellation__filter-error">Please keep messages appropriate</span>
              )}
              {!filterError && saveError && (
                <span className="constellation__filter-error">Couldn&apos;t save right now &mdash; try again in a moment</span>
              )}
            </div>
          </div>
        </div>
      </div>

      {entranceFlightActive && (
        <EntranceFlightOverlay
          sceneRef={sceneRef}
          skyCanvasRef={canvasRef}
          onFinish={finishSpawnFlight}
        />
      )}
    </>
  )
}
