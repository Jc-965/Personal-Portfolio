import { useRef, useCallback, useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { clamp } from './terrainField.ts'
import {
  DEFORM_SIZE,
  applyBrush as stampBrush,
  createBaseHeights,
  createDeformationGrid,
  createDeformationPixels,
  decayDeformation,
  encodeDeformation,
  sampleDeformation,
  type BrushMode,
} from './terrainDeformation.ts'

export const DEFAULT_DECAY_AMOUNT = 0.5
/** Decay waits this long after the last brush stamp, so a stroke does not fade while it is drawn. */
const DECAY_DELAY_MS = 100

interface TerrainDeformationOptions {
  decayEnabled: boolean
  decayAmount: number
}

export type TerrainDeformation = ReturnType<typeof useTerrainDeformation>

/**
 * Owns the sculpted height grid and its texture. The returned object and its functions keep their identity for
 * the life of the component, because the terrain material is built from them and frame callbacks call them. The
 * decay settings are therefore read through refs.
 */
export function useTerrainDeformation({ decayEnabled, decayAmount }: TerrainDeformationOptions) {
  const dataRef = useRef(createDeformationGrid())
  const scratchRef = useRef(createDeformationGrid())
  const baseHeightsRef = useRef<Float32Array | null>(null)
  const textureRef = useRef<THREE.DataTexture | null>(null)
  const needsUploadRef = useRef(false)
  const lastDeformTime = useRef(0)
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
        createDeformationPixels(),
        DEFORM_SIZE,
        DEFORM_SIZE,
        THREE.RedFormat,
        THREE.UnsignedByteType
      )
      textureRef.current.needsUpdate = true
    }
    return textureRef.current
  }, [])

  const applyBrush = useCallback((u: number, v: number, mode: BrushMode, strengthMul: number) => {
    baseHeightsRef.current ??= createBaseHeights()
    stampBrush(dataRef.current, scratchRef.current, baseHeightsRef.current, u, v, mode, strengthMul)
    needsUploadRef.current = true
    hasActiveData.current = true
    lastDeformTime.current = performance.now()
  }, [])

  /** Runs once per frame: decays the grid and uploads it when it changed. */
  const update = useCallback(() => {
    if (!hasActiveData.current) return

    const now = performance.now()
    const shouldDecay = decayEnabledRef.current && decayAmountRef.current > 0
    if (shouldDecay && now - lastDeformTime.current > DECAY_DELAY_MS) {
      if (decayDeformation(dataRef.current, decayAmountRef.current)) {
        needsUploadRef.current = true
      } else {
        hasActiveData.current = false
      }
    }

    if (needsUploadRef.current && textureRef.current) {
      encodeDeformation(dataRef.current, textureRef.current.image.data as Uint8Array)
      textureRef.current.needsUpdate = true
      needsUploadRef.current = false
    }
  }, [])

  const getDeformOffset = useCallback(
    (worldX: number, worldZ: number) => sampleDeformation(dataRef.current, worldX, worldZ),
    [],
  )

  useEffect(() => {
    return () => {
      textureRef.current?.dispose()
    }
  }, [])

  return useMemo(
    () => ({ getTexture, applyBrush, update, getDeformOffset }),
    [getTexture, applyBrush, update, getDeformOffset],
  )
}
