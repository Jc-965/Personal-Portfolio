import type { PerformanceProfile } from './profile.ts'

/**
 * Everything the main thread tells the renderer. The same messages drive the
 * renderer whether it runs inline or inside the worker. Coordinates and sizes
 * are CSS pixels in the viewport, `gyro` is the smoothed device tilt on each
 * axis, and `scroll` is the page's progress from 0 to 1.
 */
export type BackgroundMessage =
  | { type: 'resize'; width: number; height: number; profile: PerformanceProfile }
  | { type: 'pointer'; x: number; y: number }
  | { type: 'leave' }
  | { type: 'interact'; x: number; y: number }
  | { type: 'end' }
  | { type: 'gyro'; x: number; y: number }
  | { type: 'scroll'; progress: number }
  | { type: 'covered'; covered: boolean }
  | { type: 'hidden'; hidden: boolean }

/** First and only message the worker receives before the stream above. */
export interface WorkerInit {
  type: 'init'
  canvas: OffscreenCanvas
  reducedMotion: boolean
}
