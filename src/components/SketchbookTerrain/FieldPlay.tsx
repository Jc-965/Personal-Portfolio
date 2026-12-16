import { useEffect, useMemo, useRef, type RefObject } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import Canoe from './Canoe'
import WaterPlay from './WaterPlay'
import { nearestInteraction, type View } from './interact.ts'
import type { TerrainHeightSampler } from './sketchbookCamera.ts'
import { USE_BUFFER_MS, prompt } from './useAction.ts'

/** Seconds between two looks for the nearest usable thing. */
const LOOK_INTERVAL = .1

interface FieldPlayProps {
  /** True in Explore while nothing covers the scene. The prompt is hidden otherwise. */
  active: boolean
  /** When the use key or button was last pressed, from performance.now(). The watcher clears it. */
  useAtRef: RefObject<number>
  /** The sculpted ground with no floor at the water level. */
  bed: TerrainHeightSampler
}

// Finds the nearest thing the visitor can use, a few times a second, and uses it when they ask. The prompt in
// the interface follows through the store in useAction.ts, which changes only when the nearest thing does.
function UseWatcher({ active, useAtRef }: Pick<FieldPlayProps, 'active' | 'useAtRef'>) {
  const view = useMemo<View>(() => ({ position: new THREE.Vector3(), direction: new THREE.Vector3() }), [])
  const waited = useRef(LOOK_INTERVAL)

  useEffect(() => {
    if (!active) prompt.show(null)
    return () => prompt.show(null)
  }, [active])

  useFrame(({ camera }, delta) => {
    if (!active) return
    const pressedAt = useAtRef.current
    waited.current += delta
    if (!pressedAt && waited.current < LOOK_INTERVAL) return
    waited.current = 0
    view.position.copy(camera.position)
    camera.getWorldDirection(view.direction)
    const found = nearestInteraction(view)
    if (pressedAt) {
      useAtRef.current = 0
      if (found && performance.now() - pressedAt < USE_BUFFER_MS) {
        found.act()
        // What is offered has usually changed, so look again on the next frame.
        waited.current = LOOK_INTERVAL
        return
      }
    }
    prompt.show(found)
  })
  return null
}

/**
 * What a visitor can do in Explore besides walk: the use action, the canoe, skipping stones, and paper boats.
 * The landmarks register their own actions from Landmarks.tsx.
 */
export default function FieldPlay({ active, useAtRef, bed }: FieldPlayProps) {
  return (
    <>
      <UseWatcher active={active} useAtRef={useAtRef} />
      <Canoe bed={bed} />
      <WaterPlay bed={bed} />
    </>
  )
}
