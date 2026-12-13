// Realtime Database access through its REST API with a service account. The
// database rules do not apply to these requests, so every check on what a
// visitor may change happens in the API routes before they call this module.
import crypto from 'node:crypto'

const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const FIREBASE_SCOPE = 'https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/userinfo.email'
const REQUEST_TIMEOUT_MS = 10000

// Reused across requests while the function instance stays warm.
let cachedAccessToken = null
let cachedAccessTokenExpiresAt = 0

// The key is the service account JSON, either raw or base64 encoded.
function decodeServiceAccountKey(rawKey) {
  if (!rawKey) return null

  try {
    return JSON.parse(rawKey)
  } catch {
    try {
      return JSON.parse(Buffer.from(rawKey, 'base64').toString('utf8'))
    } catch {
      return null
    }
  }
}

function getFirebaseConfig() {
  const serviceAccount = decodeServiceAccountKey(process.env.FIREBASE_SERVICE_ACCOUNT_KEY)
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL || serviceAccount?.client_email
  const privateKey = (process.env.FIREBASE_PRIVATE_KEY || serviceAccount?.private_key || '').replace(/\\n/g, '\n')
  const databaseUrl = process.env.FIREBASE_DATABASE_URL || process.env.VITE_FIREBASE_DATABASE_URL

  if (!clientEmail || !privateKey || !databaseUrl) {
    throw new Error('missing_firebase_admin_config')
  }

  return { clientEmail, privateKey, databaseUrl: databaseUrl.replace(/\/$/, '') }
}

function base64url(value) {
  return Buffer.from(value).toString('base64url')
}

function createServiceAccountJwt({ clientEmail, privateKey }) {
  const now = Math.floor(Date.now() / 1000)
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const payload = base64url(JSON.stringify({
    iss: clientEmail,
    sub: clientEmail,
    aud: TOKEN_URL,
    iat: now,
    exp: now + 3600,
    scope: FIREBASE_SCOPE,
  }))
  const unsignedToken = `${header}.${payload}`
  const signature = crypto
    .createSign('RSA-SHA256')
    .update(unsignedToken)
    .sign(privateKey, 'base64url')

  return `${unsignedToken}.${signature}`
}

async function getAccessToken(config) {
  // Refresh a minute early so a token never expires mid-request.
  if (cachedAccessToken && Date.now() < cachedAccessTokenExpiresAt - 60000) {
    return cachedAccessToken
  }

  const response = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: createServiceAccountJwt(config),
    }),
  })

  if (!response.ok) {
    throw new Error(`firebase_token_failed:${response.status}`)
  }

  const token = await response.json()
  cachedAccessToken = token.access_token
  cachedAccessTokenExpiresAt = Date.now() + (Number(token.expires_in) || 3600) * 1000
  return cachedAccessToken
}

async function firebaseFetch(path, init = {}) {
  const config = getFirebaseConfig()
  const accessToken = await getAccessToken(config)
  return fetch(`${config.databaseUrl}/${path}.json`, {
    ...init,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    headers: {
      'Authorization': `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  })
}

async function requestError(code, response) {
  const text = await response.text().catch(() => '')
  return new Error(`${code}:${response.status}:${text}`)
}

async function firebaseRequest(path, init) {
  const response = await firebaseFetch(path, init)
  if (!response.ok) throw await requestError('firebase_rest_failed', response)
  return response
}

/** Send a request to a database path and return the parsed response body. */
export async function firebaseRest(path, init = {}) {
  const response = await firebaseRequest(path, init)

  if (response.status === 204) return null
  return response.json()
}

/** Read a path together with its ETag, for a later conditional write. */
export async function firebaseRestWithEtag(path) {
  const response = await firebaseRequest(path, {
    headers: { 'X-Firebase-ETag': 'true' },
  })
  return {
    data: await response.json(),
    etag: response.headers.get('etag'),
  }
}

/**
 * Write `value` to a path only if it still has the given ETag. Returns false
 * when the data changed in the meantime.
 */
export async function firebaseConditionalPut(path, value, etag) {
  const response = await firebaseFetch(path, {
    method: 'PUT',
    headers: { 'If-Match': etag || 'null_etag' },
    body: JSON.stringify(value),
  })

  if (response.status === 412) return false
  if (!response.ok) throw await requestError('firebase_conditional_put_failed', response)
  return true
}
