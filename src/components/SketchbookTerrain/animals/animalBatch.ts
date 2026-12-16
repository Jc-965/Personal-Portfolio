// Every animal and every prop of the animals in one draw call.
//
// The models are copied into a single geometry, and each vertex carries the number of the slot it belongs to. A
// slot is one row of a small float texture that holds the animal's pose, its place in the world, and a tint. The
// vertex shader reads that row, so moving thirty animals costs one texture upload and no per-animal draw.
import * as THREE from 'three'
import { POSE_LENGTH } from './animalRig.ts'
import { createAnimalMaterial } from './animalMaterial.ts'

/** Texels per slot: six hold the pose, three hold the rows of the transform, and one holds the tint. */
export const SLOT_TEXELS = 10
const STRIDE = SLOT_TEXELS * 4
const MATRIX = POSE_LENGTH
const TINT = MATRIX + 12

export interface AnimalBatch {
  mesh: THREE.Mesh
  /** The pose values of a slot, as a view into the texture's data. locomotion.ts writes them in place. */
  pose: (slot: number) => Float32Array
  /**
   * Put a slot in the world. The angles are those of Object3D.rotation with the order YZX: `heading` turns the
   * model around y, then `pitch` tips its nose up, then `roll` leans it over.
   */
  place: (slot: number, x: number, y: number, z: number, heading: number, pitch: number, roll: number, scale: number) => void
  /** Collapse a slot to a point, which draws nothing. */
  hide: (slot: number) => void
  /** Multiply the model's colours. White leaves them as they were built. */
  tint: (slot: number, r: number, g: number, b: number) => void
  /** Upload the slots. Call it once a frame, after the last write. */
  commit: () => void
  dispose: () => void
}

/**
 * Build the batch from one model per slot. A model may appear in many slots. The models are only read, so the
 * caller keeps and disposes them.
 */
export function createAnimalBatch(models: THREE.BufferGeometry[]): AnimalBatch {
  let total = 0
  for (const model of models) total += model.attributes.position.count
  const positions = new Float32Array(total * 3)
  const colours = new Float32Array(total * 3)
  const rigs = new Float32Array(total * 4)
  const slots = new Float32Array(total)
  let offset = 0
  models.forEach((model, slot) => {
    const count = model.attributes.position.count
    positions.set(model.attributes.position.array, offset * 3)
    colours.set(model.attributes.color.array, offset * 3)
    rigs.set(model.attributes.rig.array, offset * 4)
    slots.fill(slot, offset, offset + count)
    offset += count
  })
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3))
  geometry.setAttribute('rig', new THREE.BufferAttribute(rigs, 4))
  geometry.setAttribute('slot', new THREE.BufferAttribute(slots, 1))

  const rows = Math.max(1, models.length)
  const data = new Float32Array(rows * STRIDE)
  for (let slot = 0; slot < rows; slot++) data.fill(1, slot * STRIDE + TINT, slot * STRIDE + TINT + 3)
  const texture = new THREE.DataTexture(data, SLOT_TEXELS, rows, THREE.RGBAFormat, THREE.FloatType)
  texture.minFilter = texture.magFilter = THREE.NearestFilter
  texture.generateMipmaps = false
  texture.needsUpdate = true

  const material = createAnimalMaterial(texture)
  const mesh = new THREE.Mesh(geometry, material)
  // The slots are spread over the whole valley, so the batch is always in view.
  mesh.frustumCulled = false
  mesh.matrixAutoUpdate = false

  return {
    mesh,
    pose: slot => data.subarray(slot * STRIDE, slot * STRIDE + POSE_LENGTH),
    place(slot, x, y, z, heading, pitch, roll, scale) {
      const ch = Math.cos(heading) * scale, sh = Math.sin(heading) * scale
      const cp = Math.cos(pitch), sp = Math.sin(pitch)
      const cr = Math.cos(roll), sr = Math.sin(roll)
      const at = slot * STRIDE + MATRIX
      data[at] = ch * cp
      data[at + 1] = sh * sr - ch * sp * cr
      data[at + 2] = ch * sp * sr + sh * cr
      data[at + 3] = x
      data[at + 4] = sp * scale
      data[at + 5] = cp * cr * scale
      data[at + 6] = -cp * sr * scale
      data[at + 7] = y
      data[at + 8] = -sh * cp
      data[at + 9] = sh * sp * cr + ch * sr
      data[at + 10] = ch * cr - sh * sp * sr
      data[at + 11] = z
    },
    hide(slot) {
      data.fill(0, slot * STRIDE + MATRIX, slot * STRIDE + MATRIX + 12)
    },
    tint(slot, r, g, b) {
      const at = slot * STRIDE + TINT
      data[at] = r
      data[at + 1] = g
      data[at + 2] = b
    },
    commit() {
      texture.needsUpdate = true
    },
    dispose() {
      geometry.dispose()
      material.dispose()
      texture.dispose()
    },
  }
}
