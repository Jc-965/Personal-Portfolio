import type { Star } from './star.ts'

export type PositionPatch = { x: number; y: number }

type WritePosition = (starKey: string, x: number, y: number) => Promise<boolean>

interface PositionSyncOptions {
  /** The visitor's star as currently known. Nothing is sent until it has a database key. */
  getStar: () => Star | null
  /** True while the sky runs from the local cache. Nothing is sent then either. */
  isOffline: () => boolean
  /** Send a position through the API. Must settle without rejecting. */
  sendViaApi: (starKey: string, patch: PositionPatch) => Promise<unknown>
  /** Clock in milliseconds. Tests replace it. */
  now?: () => number
}

// Minimum time between position writes. Direct writes use the open Firebase
// WebSocket and can run near frame rate. API writes go through a serverless
// function, and 80 ms keeps one visitor under its limit of 900 updates a
// minute. A slow round trip lowers either rate further.
const DIRECT_INTERVAL_MS = 40
const API_INTERVAL_MS = 80

/**
 * Sends the visitor's star position as it moves. Only the latest position is
 * kept and one write is in flight at a time, so positions the network cannot
 * keep up with are skipped and the most recent one goes out next.
 */
export function createPositionSync({
  getStar,
  isOffline,
  sendViaApi,
  now = () => performance.now(),
}: PositionSyncOptions) {
  let latest: PositionPatch | null = null
  let inFlight = false
  let lastSentAt = 0
  let timer: ReturnType<typeof setTimeout> | null = null
  let direct: { uid: string; write: WritePosition } | null = null
  // Set when a direct write fails. Undeployed rules or revoked auth do not
  // recover mid-session, so every later position goes through the API.
  let directBroken = false

  // A direct write needs a signed-in uid that matches the ownerUid stored on
  // the star, which is what the database rules check.
  const canWriteDirectly = (star: Star | null) =>
    direct !== null && !directBroken && Boolean(star?.key) && star?.ownerUid === direct.uid

  function send() {
    timer = null
    const patch = latest
    const star = getStar()
    const starKey = star?.key
    if (!patch || !starKey || isOffline()) return

    latest = null
    inFlight = true
    lastSentAt = now()

    const viaApi = () => sendViaApi(starKey, patch).then(() => undefined)
    const request = direct && canWriteDirectly(star)
      ? direct.write(starKey, patch.x, patch.y).then(ok => {
          if (ok) return
          // Send the same position through the API so the move is not lost.
          directBroken = true
          return viaApi()
        })
      : viaApi()

    void request.finally(() => {
      inFlight = false
      if (latest) drain()
    })
  }

  /** Schedule a write if a position is waiting and nothing blocks it. */
  function drain() {
    if (inFlight || timer !== null || !latest) return
    const star = getStar()
    if (!star?.key || isOffline()) return

    const interval = canWriteDirectly(star) ? DIRECT_INTERVAL_MS : API_INTERVAL_MS
    const elapsed = now() - lastSentAt
    timer = setTimeout(send, Math.max(0, interval - elapsed))
  }

  return {
    /** Replace the waiting position and send it when the interval allows. */
    queue(patch: PositionPatch) {
      latest = patch
      drain()
    },
    /** Send the waiting position without waiting out the interval, as when a drag ends. */
    flush() {
      if (timer !== null) {
        clearTimeout(timer)
        timer = null
      }
      lastSentAt = 0
      drain()
    },
    /** Retry after the star gains its key or the connection comes back. */
    drain,
    /** Use direct database writes for a star whose ownerUid is `uid`. */
    enableDirectWrites(uid: string, write: WritePosition) {
      direct = { uid, write }
    },
    cancel() {
      if (timer !== null) {
        clearTimeout(timer)
        timer = null
      }
    },
  }
}

export type PositionSync = ReturnType<typeof createPositionSync>
