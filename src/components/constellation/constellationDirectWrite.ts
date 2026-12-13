import { ref as dbRef, update } from 'firebase/database'
import { getFirebase, getFirebaseApp } from './firebase'

/**
 * Direct position writes for the visitor's own star. A drag writes x and y to
 * Firebase over the open WebSocket, which saves a serverless function call and
 * a REST request for every position.
 *
 * The database rules let a signed-in client write only stars/$key/x and
 * stars/$key/y, and only when the star's ownerUid equals the anonymous uid
 * from this module. Creating a star, changing its colour or message, and
 * merging all go through the API.
 *
 * Imported dynamically, like constellationRealtime, so the Firebase SDK stays
 * out of the initial bundle.
 */

let uidPromise: Promise<string | null> | null = null

export function ensureAnonymousUid(): Promise<string | null> {
  if (!uidPromise) {
    uidPromise = signIn().then(uid => {
      // Do not cache a failed sign-in (provider disabled, network down), so
      // the next call tries again.
      if (uid == null) uidPromise = null
      return uid
    })
  }
  return uidPromise
}

async function signIn(): Promise<string | null> {
  try {
    const app = getFirebaseApp()
    if (!app) return null
    const { getAuth, signInAnonymously } = await import('firebase/auth')
    const auth = getAuth(app)
    if (auth.currentUser) return auth.currentUser.uid
    const credential = await signInAnonymously(auth)
    return credential.user.uid
  } catch (error) {
    if (import.meta.env.DEV) {
      console.warn('Anonymous auth unavailable; falling back to API writes:', error)
    }
    return null
  }
}

export async function writeStarPosition(
  starKey: string,
  x: number,
  y: number,
): Promise<boolean> {
  try {
    const database = getFirebase()
    if (!database) return false
    // One multi-path update writes x and y atomically. The security rules
    // check each path separately.
    await update(dbRef(database), {
      [`stars/${starKey}/x`]: x,
      [`stars/${starKey}/y`]: y,
    })
    return true
  } catch {
    return false
  }
}
