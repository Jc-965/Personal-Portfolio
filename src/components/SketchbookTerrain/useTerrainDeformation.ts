import { useRef, useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react'
import * as THREE from 'three'
import { activeWorld, groundHeight } from './terrainCache.ts'
import { clamp } from './terrainField.ts'
import {
  DEFORM_SIZE,
  applyBrush as stampBrush,
  createBaseHeights,
  createDeformationGrid,
  decayDeformation,
  sampleDeformation,
  ridgeOffset,
  DEFORM_WORLD_STRENGTH,
  type BrushMode,
} from './terrainDeformation.ts'
import { campusFor } from './campus/gate.ts'

export const DEFAULT_DECAY_AMOUNT = 0.5
/** Decay waits this long after the last brush stamp, so a stroke does not fade while it is drawn. */
const DECAY_DELAY_MS = 100

interface TerrainDeformationOptions {
  ridge: number[] | null
  decayEnabled: boolean
  decayAmount: number
}

export type TerrainDeformation = ReturnType<typeof useTerrainDeformation>['deformation']

/**
 * Owns the sculpted height grid and its texture. The returned object and its functions keep their identity for
 * the life of the component, because the terrain material is built from them and frame callbacks call them. The
 * decay settings are therefore read through refs.
 */
export function useTerrainDeformation({ decayEnabled, decayAmount, ridge }: TerrainDeformationOptions) {
  const data = useMemo(() => createDeformationGrid(), [])
  const combined = useMemo(() => createDeformationGrid(), [])
  const melody = useMemo(() => createDeformationGrid(), [])
  // On the campus only the lawns can be sculpted. The mask is 1 on a lawn and 0 under buildings and paving.
  const mask = useMemo(() => campusFor(activeWorld())?.sculptMask(), [])
  const revision = useRef(0)
  const history = useRef({ undo: [] as Float32Array[], redo: [] as Float32Array[], drawing: false })
  const [available, setAvailable] = useState({ undo: false, redo: false })
  const scratch = useMemo(() => createDeformationGrid(), [])
  const baseHeightsRef = useRef<Float32Array | null>(null)
  const textureRef = useRef<THREE.DataTexture | null>(null)
  const needsUploadRef = useRef(false)
  const lastDeformTime = useRef(0)
  const decayTime = useRef(0)
  const hasActiveData = useRef(false)
  const decayEnabledRef = useRef(decayEnabled)
  const decayAmountRef = useRef(decayAmount)

  useEffect(() => {
    decayEnabledRef.current = decayEnabled
    decayAmountRef.current = clamp(decayAmount, 0, 1)
  }, [decayAmount, decayEnabled])

  const getTexture = useCallback(() => {
    if (!textureRef.current) {
      textureRef.current = new THREE.DataTexture(
        combined,
        DEFORM_SIZE,
        DEFORM_SIZE,
        THREE.RedFormat,
        THREE.FloatType
      )
      textureRef.current.needsUpdate = true
    }
    return textureRef.current
  }, [combined])

  const upload = useCallback(() => {
    for (let i = 0; i < data.length; i++) combined[i] = data[i] + melody[i]
    if (textureRef.current) textureRef.current.needsUpdate = true
    needsUploadRef.current = false
    revision.current++
  }, [combined, data, melody])

  useLayoutEffect(() => {
    if (ridge) {
      melody.set(createBaseHeights((x, z) => ridgeOffset(ridge, x, z, groundHeight(x, z))))
    } else melody.fill(0)
    baseHeightsRef.current = null
    upload()
  }, [melody, ridge, upload])

  const restore = useCallback((action: 'undo' | 'redo') => {
    const stacks = history.current
    const snapshot = stacks[action].pop()
    if (!snapshot) return
    stacks[action === 'undo' ? 'redo' : 'undo'].push(data.slice())
    data.set(snapshot)
    stacks.drawing = false
    hasActiveData.current = true
    setAvailable({ undo: !!stacks.undo.length, redo: !!stacks.redo.length })
    upload()
  }, [data, upload])

  const endStroke = useCallback(() => { history.current.drawing = false }, [])

  const applyBrush = useCallback((u: number, v: number, mode: BrushMode, strengthMul: number, radius: number) => {
    if (!baseHeightsRef.current) {
      const heights = createBaseHeights(groundHeight)
      for (let i = 0; i < heights.length; i++) heights[i] += melody[i] * DEFORM_WORLD_STRENGTH
      baseHeightsRef.current = heights
    }
    // Scratch still holds the pre-stroke grid. A blocked or unchanged stamp costs no history or upload.
    if (!stampBrush(data, scratch, baseHeightsRef.current, u, v, mode, strengthMul, radius, mask)) return
    const stacks = history.current
    if (!stacks.drawing) {
      stacks.drawing = true
      stacks.undo.push(scratch.slice())
      if (stacks.undo.length > 24) stacks.undo.shift()
      stacks.redo.length = 0
      setAvailable({ undo: true, redo: false })
    }
    needsUploadRef.current = true
    hasActiveData.current = true
    lastDeformTime.current = performance.now()
    decayTime.current = 0
  }, [data, melody, scratch, mask])

  /** Runs once per frame: decays the grid and uploads it when it changed. */
  const update = useCallback((delta: number) => {
    if (!hasActiveData.current) return

    const now = performance.now()
    const shouldDecay = decayEnabledRef.current && decayAmountRef.current > 0
    if (shouldDecay && now - lastDeformTime.current > DECAY_DELAY_MS) {
      // Avoid scanning and uploading the whole grid at 120+ Hz, while preserving
      // the same decay time across devices and ignoring long pauses in a dialog.
      decayTime.current += Math.min(.1, delta)
      if (decayTime.current >= 1 / 60) {
        hasActiveData.current = decayDeformation(data, decayAmountRef.current, decayTime.current)
        needsUploadRef.current = true
        decayTime.current = 0
      }
    }

    if (needsUploadRef.current) upload()
  }, [data, upload])

  const getDeformOffset = useCallback(
    (worldX: number, worldZ: number) => sampleDeformation(combined, worldX, worldZ),
    [combined],
  )

  useEffect(() => {
    return () => {
      textureRef.current?.dispose()
    }
  }, [])

  const deformation = useMemo(
    () => ({ getTexture, applyBrush, endStroke, update, getDeformOffset, revision, mask }),
    [getTexture, applyBrush, endStroke, update, getDeformOffset, mask],
  )
  return { deformation, available, restore }
}
