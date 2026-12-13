import { initializeApp } from 'firebase/app'
import { getDatabase, type Database } from 'firebase/database'
import { initializeAppCheck, ReCaptchaV3Provider } from 'firebase/app-check'

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  databaseURL: import.meta.env.VITE_FIREBASE_DATABASE_URL,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
}

const missingFirebaseConfig = Object.entries(firebaseConfig)
  .filter(([, value]) => !value)
  .map(([key]) => key)

let firebaseApp: ReturnType<typeof initializeApp> | null = null
let database: Database | null = null

/**
 * The Firebase app, or null when configuration is missing or initialisation
 * failed. Anonymous auth needs the app, not the database. The app is created
 * through getFirebase() so that App Check is set up first.
 */
export function getFirebaseApp(): ReturnType<typeof initializeApp> | null {
  getFirebase()
  return firebaseApp
}

/** The Realtime Database, or null when configuration is missing or initialisation failed. */
export function getFirebase(): Database | null {
  if (!firebaseApp) {
    if (missingFirebaseConfig.length > 0) {
      if (import.meta.env.DEV) {
        console.warn(`Firebase is disabled; missing ${missingFirebaseConfig.join(', ')}.`)
      }
      return null
    }
    try {
      firebaseApp = initializeApp(firebaseConfig)

      // App Check with reCAPTCHA v3, which needs no user interaction, attests
      // that requests come from this site. It is set up only when a site key
      // is configured. Enforcement is a separate switch in the Firebase
      // console, so without a key or before enforcement nothing changes for
      // visitors.
      const appCheckSiteKey = import.meta.env.VITE_RECAPTCHA_SITE_KEY
      if (appCheckSiteKey) {
        try {
          if (import.meta.env.DEV) {
            // Development builds attest with a debug token. The first run
            // prints it in the browser console, and it must be registered in
            // the Firebase console under App Check, Apps, Manage debug tokens.
            ;(self as { FIREBASE_APPCHECK_DEBUG_TOKEN?: boolean }).FIREBASE_APPCHECK_DEBUG_TOKEN = true
          }
          initializeAppCheck(firebaseApp, {
            provider: new ReCaptchaV3Provider(appCheckSiteKey),
            isTokenAutoRefreshEnabled: true,
          })
        } catch (e) {
          // An App Check failure must not stop the database from loading.
          console.warn('App Check init failed:', e)
        }
      }

      database = getDatabase(firebaseApp)
    } catch (e) {
      console.warn('Firebase init failed:', e)
    }
  }
  return database
}
