import {
  ref as dbRef,
  onChildAdded,
  onChildChanged,
  onChildRemoved,
  onValue,
  type DataSnapshot,
} from 'firebase/database'
import { getFirebase } from './firebase'

interface ConstellationRealtimeHandlers {
  /** A star was added or changed. `value` is the unvalidated database record. */
  onStarUpdate: (key: string, value: unknown) => void
  onStarRemoved: (key: string) => void
  /** The local star list is up to date. `isInitial` is true the first time. */
  onStarsSynced: (isInitial: boolean) => void
  onMetadata: (value: unknown) => void
  onStarsError: () => void
  onMetadataError: () => void
}

/**
 * Subscribe to the stars and the metadata counters. Returns an unsubscribe
 * function, or null when Firebase is not configured.
 *
 * Stars are followed with child listeners, so a position update delivers one
 * star and the whole collection is never rebuilt. This module is imported
 * dynamically to keep the Firebase SDK out of the initial bundle.
 */
export function subscribeToConstellation({
  onStarUpdate,
  onStarRemoved,
  onStarsSynced,
  onMetadata,
  onStarsError,
  onMetadataError,
}: ConstellationRealtimeHandlers): (() => void) | null {
  const database = getFirebase()
  if (!database) return null

  const starsRef = dbRef(database, 'stars')
  let initialSyncDone = false
  const handleStar = (snapshot: DataSnapshot) => {
    if (snapshot.key) onStarUpdate(snapshot.key, snapshot.val())
  }

  const unsubscribers = [
    onChildAdded(starsRef, handleStar, onStarsError),
    onChildChanged(starsRef, handleStar, onStarsError),
    onChildRemoved(
      starsRef,
      snapshot => { if (snapshot.key) onStarRemoved(snapshot.key) },
      onStarsError,
    ),
    // Fires once the initial child events have been delivered and again after
    // every later change. Do not read the snapshot here: val() would build the
    // whole collection as an object on every star move, which is the cost the
    // child listeners avoid.
    onValue(
      starsRef,
      () => {
        const isInitial = !initialSyncDone
        initialSyncDone = true
        onStarsSynced(isInitial)
      },
      onStarsError,
    ),
    onValue(
      dbRef(database, 'metadata'),
      snapshot => onMetadata(snapshot.val()),
      onMetadataError,
    ),
  ]

  return () => unsubscribers.forEach(unsubscribe => unsubscribe())
}
