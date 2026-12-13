// Requests to the constellation's API routes. Each function catches its own
// errors and resolves to a fallback value.

interface StarRecord {
  x: number
  y: number
  color: string
  message: string
  timestamp: number
  sessionHash?: string
  visitId?: string
  ownerUid?: string
}

type StarPatch =
  | { x: number; y: number }
  | { color: string }

interface CreateStarParams {
  sessionSecret: string
  visitId: string
  x: number
  y: number
  color: string
  // Anonymous-auth uid. The database rules accept direct x and y writes from
  // the browser signed in with it. Omitted when sign-in was unavailable.
  ownerUid?: string
}

interface CreateStarResponse {
  ok?: boolean
  starKey?: string
  star?: StarRecord
}

interface StarModerationResponse {
  allowed?: boolean
  checked?: boolean
}

interface StarMessageSaveResponse {
  saved?: boolean
  allowed?: boolean
  checked?: boolean
  flagged?: boolean
}

/**
 * 'flagged' means the message failed moderation. 'unavailable' means the save
 * could not run (endpoint down, missing server configuration, rate limit,
 * network failure), and callers must not present it as a content rejection.
 */
type StarMessageSaveResult = 'saved' | 'flagged' | 'unavailable'

interface SaveStarMessageParams {
  starKey: string
  sessionSecret: string
  message: string
}

const REQUEST_TIMEOUT_MS = 8000
const MODERATION_TIMEOUT_MS = 3500

/** Run `request` with a signal that aborts it after `timeoutMs`. */
async function withTimeout<T>(timeoutMs: number, request: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await request(controller.signal)
  } finally {
    window.clearTimeout(timeout)
  }
}

function postJson(path: string, body: unknown, signal: AbortSignal): Promise<Response> {
  return fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  })
}

const postStar = (body: Record<string, unknown>) =>
  withTimeout(REQUEST_TIMEOUT_MS, signal => postJson('/api/star', body, signal))

/** Create the visitor's star. Returns its database key and record, or null on any failure. */
export async function createConstellationStar(params: CreateStarParams) {
  try {
    const response = await postStar({ action: 'create', ...params })
    if (!response.ok) return null
    const result = await response.json() as CreateStarResponse
    if (!result.ok || !result.starKey || !result.star) return null
    return { key: result.starKey, star: result.star }
  } catch {
    return null
  }
}

/** Apply a position or colour patch. Returns whether the server accepted it. */
export async function updateConstellationStar(params: {
  starKey: string
  sessionSecret: string
  patch: StarPatch
}) {
  try {
    const response = await postStar({ action: 'update', ...params })
    return response.ok
  } catch {
    return false
  }
}

/**
 * Check a message against the server's moderation without saving it. The
 * constellation uses this when a message can only be kept locally. Returns
 * true when the check cannot run: /api/star-message moderates again before
 * any message is stored.
 */
export async function isStarMessageAllowed(message: string): Promise<boolean> {
  const trimmed = message.trim()
  if (!trimmed) return true

  try {
    return await withTimeout(MODERATION_TIMEOUT_MS, async signal => {
      const response = await postJson('/api/moderate-star', { message: trimmed }, signal)
      if (!response.ok) {
        console.warn('Star moderation unavailable:', response.status)
        return true
      }
      const result = await response.json() as StarModerationResponse
      return result.allowed !== false
    })
  } catch (error) {
    if ((error as Error).name !== 'AbortError') {
      console.warn('Star moderation unavailable:', error)
    }
    return true
  }
}

/**
 * Save a message through /api/star-message, which moderates it and writes it
 * with server credentials. The database rules reject message writes from the
 * browser.
 */
export async function saveModeratedStarMessage({
  starKey,
  sessionSecret,
  message,
}: SaveStarMessageParams): Promise<StarMessageSaveResult> {
  try {
    return await withTimeout<StarMessageSaveResult>(REQUEST_TIMEOUT_MS, async signal => {
      const response = await postJson('/api/star-message', { starKey, sessionSecret, message: message.trim() }, signal)
      if (!response.ok) {
        console.warn('Star message save unavailable:', response.status)
        return 'unavailable'
      }
      const result = await response.json() as StarMessageSaveResponse
      if (result.saved === true && result.allowed !== false) return 'saved'
      return result.flagged || result.allowed === false ? 'flagged' : 'unavailable'
    })
  } catch (error) {
    if ((error as Error).name !== 'AbortError') {
      console.warn('Star message save unavailable:', error)
    }
    return 'unavailable'
  }
}
