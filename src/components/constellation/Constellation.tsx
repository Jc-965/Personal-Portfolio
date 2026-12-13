import { useRef, useState, useEffect, useCallback } from 'react'
import { m, useInView } from 'framer-motion'
import useIsPhone from '../../hooks/useIsPhone'
import {
  createConstellationStar,
  isStarMessageAllowed,
  saveModeratedStarMessage,
  updateConstellationStar,
} from './constellationApi'
import { TOOLTIP_LIFT_PX } from './drawSky'
import EntranceFlightOverlay from './EntranceFlightOverlay'
import { createPositionSync, type PositionPatch, type PositionSync } from './positionSync'
import {
  clearStarAnimation,
  createSkyScene,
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
  STAR_COLORS,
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
import StarEditor, { type MessageSaveError, type MessageSaveResult } from './StarEditor'
import {
  createStarStore,
  findStarPosition,
  insertStar,
  removeStarAt,
  replaceStarAt,
  replaceStarList,
} from './starStore'
import { useSkyCanvas } from './useSkyCanvas'
import { useSkyInput } from './useSkyInput'

// A blocked connection retries without reporting an error, so the sky is
// labelled offline after this long without a first sync.
const CONNECTION_STALL_TIMEOUT_MS = 8000
const CACHE_WRITE_DELAY_MS = 500
const SPAWN_FLIGHT_DURATION_MS = 1000
// How long star creation waits for anonymous sign-in. Without a uid the star
// has no ownerUid, and its positions go through the API for this visit.
const OWNER_UID_WAIT_MS = 2500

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

  // The stars and their animation state are mutable objects in refs. They
  // change on every realtime event and pointer move, and the canvas is painted
  // from them directly, so none of it goes through React state.
  const storeRef = useRef(createStarStore())
  const sceneRef = useRef(createSkyScene())
  const positionSyncRef = useRef<PositionSync | null>(null)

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

  // Start each visitor on a random colour, so new stars are spread across the
  // palette.
  const [selectedColor, setSelectedColor] = useState(
    () => STAR_COLORS[Math.floor(Math.random() * STAR_COLORS.length)].value,
  )
  const [totalStarsEver, setTotalStarsEver] = useState(0)
  const [starsSinceMerge, setStarsSinceMerge] = useState(0)
  const [mergeCount, setMergeCount] = useState(0)
  // Mounts the full-viewport overlay canvas while the entrance flight runs.
  const [entranceFlightActive, setEntranceFlightActive] = useState(false)
  // Set when the server could not store the visitor's message, whether the
  // editor or star creation sent it.
  const [saveError, setSaveError] = useState<MessageSaveError | null>(null)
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

  const requestDraw = useSkyCanvas({ canvasRef, containerRef, tooltipRef, storeRef, sceneRef })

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

  const moveVisitStar = useCallback((point: PositionPatch) => {
    applyVisitStarPatchLocally(point)
    getPositionSync().queue(point)
  }, [applyVisitStarPatchLocally, getPositionSync])

  const flushPosition = useCallback(() => getPositionSync().flush(), [getPositionSync])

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

  const handleColorSelect = useCallback((color: string) => {
    setSelectedColor(color)
    if (!sceneRef.current.visitStar) return
    applyVisitStarPatchLocally({ color })
    saveColor(color)
  }, [applyVisitStarPatchLocally, saveColor])

  // A keyed star on a live connection saves its message through the API, which
  // moderates it. Otherwise the message is kept locally after the same
  // moderation check, and a star that is still being created sends it once it
  // has its key.
  const saveMessage = useCallback(async (message: string): Promise<MessageSaveResult> => {
    const star = sceneRef.current.visitStar
    if (!star) return null

    if (star.key && !localFallbackRef.current) {
      const result = await saveModeratedStarMessage({
        starKey: star.key,
        sessionSecret: getSessionSecret(),
        message,
      })
      setSaveError(result === 'unavailable' ? 'unavailable' : null)
      if (result === 'saved') applyVisitStarPatchLocally({ message })
      return result
    }

    // The local result replaces any earlier server failure in the status line.
    setSaveError(null)
    if (message && !(await isStarMessageAllowed(message))) return 'flagged'
    applyVisitStarPatchLocally({ message })
    return 'saved'
  }, [applyVisitStarPatchLocally])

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

  // The local star list is up to date: the first sync has delivered every live
  // star, or a later change has been applied.
  const handleStarsSynced = useCallback((isInitial: boolean) => {
    const store = storeRef.current
    const scene = sceneRef.current
    localFallbackRef.current = false
    setConnectionStatus('live')
    initialSyncDoneRef.current = true

    if (isInitial) {
      // A cached star that was merged away while this browser was closed
      // never gets a child_removed event. Drop such stars now that the first
      // sync has delivered every live key.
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
  }, [getPositionSync, requestDraw, scheduleDerivedSync])

  const handleMetadata = useCallback((value: unknown) => {
    const data = value as Record<string, unknown> | null
    metadataUnavailableRef.current = false
    if (!data) return

    const metadataTotal = parseFiniteNumber(data.totalStarsEver)
    if (metadataTotal != null) {
      metadataTotalRef.current = metadataTotal
      const total = getDisplayedTotal(storeRef.current.totalCount, metadataTotal)
      setTotalStarsEver(total)
      writeCachedTotal(total)
    }
    const nextMergeCount = parseFiniteNumber(data.mergeCount)
    if (nextMergeCount != null) {
      setMergeCount(nextMergeCount)
      writeCachedMergeCount(nextMergeCount)
    }
  }, [])

  // Without the metadata node, the counters are estimated from the stars.
  const handleMetadataError = useCallback(() => {
    metadataUnavailableRef.current = true
    if (metadataTotalRef.current == null) {
      const store = storeRef.current
      setTotalStarsEver(store.totalCount)
      setMergeCount(getFallbackMergeCount(store.stars, store.totalCount))
    }
  }, [])

  // Show the cached sky, then load Firebase and subscribe. Firebase is imported
  // dynamically, so it stays out of the initial bundle and the section renders
  // without waiting for it.
  useEffect(() => {
    let disposed = false
    let unsubscribe: (() => void) | null = null

    loadLocalState()

    // The cached sky stays interactive while this timer runs.
    const stallTimeout = window.setTimeout(
      activateLocalFallback,
      CONNECTION_STALL_TIMEOUT_MS,
    )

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
            handleStarsSynced(isInitial)
          },
          onMetadata: value => {
            if (disposed) return
            handleMetadata(value)
          },
          onStarsError: activateLocalFallback,
          onMetadataError: handleMetadataError,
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
    handleMetadata,
    handleMetadataError,
    handleStarsSynced,
    loadLocalState,
    removeRemoteStar,
    upsertRemoteStar,
  ])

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
          if (result === 'flagged' || result === 'unavailable') setSaveError(result)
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

  const {
    isDraggingVisitStar,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    handlePointerCancel,
    handleCanvasKeyDown,
    handleMouseMove,
    handleMouseLeave,
  } = useSkyInput({
    canvasRef,
    storeRef,
    sceneRef,
    requestDraw,
    syncTooltip,
    cancelVisitStarAnimations,
    moveVisitStar,
    flushPosition,
  })

  // Stop position sync on unmount, and write the pending cache snapshot so it
  // is not lost.
  useEffect(() => {
    return () => {
      positionSyncRef.current?.cancel()
      if (cacheWriteTimeoutRef.current !== null) {
        window.clearTimeout(cacheWriteTimeoutRef.current)
        flushCachedSnapshot()
      }
    }
  }, [flushCachedSnapshot])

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
          Visitors
        </p>
        <h2>Leave your mark in the constellation</h2>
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
            offline view, live stars unavailable
          </span>
        )}
      </div>

      <p className="constellation__intro">
        You already have a star in this sky, and everyone visiting can see it.
        Drag it to move it, or double-{isPhone ? 'tap' : 'click'} an empty patch of sky to send
        it there. You can also change its color and add a message.
        {' '}When the sky reaches {MERGE_THRESHOLD} regular stars, they merge into {MEGA_STAR_COUNT} mega stars in the densest areas.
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
            ? 'Constellation sky. Drag your star to move it, double-click or double-tap open sky to send it there, or use the arrow keys. Hold Shift to move in larger steps.'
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
          <p>No messages yet.</p>
        )}
      </section>

      <StarEditor
        hasVisitStar={hasVisitStar}
        isPhone={isPhone}
        selectedColor={selectedColor}
        onColorSelect={handleColorSelect}
        onSaveMessage={saveMessage}
        saveError={saveError}
        onMessageChange={() => setSaveError(null)}
      />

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
