/**
 * Pure helpers for the name in the hero scene: a signed distance field of the
 * lettering, and where its slab sits in the world. No DOM here.
 */
// The extension keeps this pure module runnable under Node's test runner.
import { CAMERA, RIG, clamp01 } from './world.ts'

/** Distance field texture size in texels. The slab keeps this aspect. */
export const NAME_TEXTURE = { width: 320, height: 200 } as const

/** Texels of distance encoded on either side of the letter edge. */
export const NAME_SPREAD = 12

/** World-space slab: centre position, width, and height. Its depth is fixed in the shader. */
export interface NameSlab {
  pos: [number, number, number]
  size: [number, number]
}

/** Where the lettering must land, in the opening camera's screen space: x from -aspect to aspect, y from -1 to 1. */
export interface SlabAnchor {
  /** Narrow viewports use the centred gateway rig, and the lettering may span most of the width. */
  narrow: boolean
  /** Viewport width divided by height. */
  aspect: number
  /** Left edge of the introduction copy. */
  left: number
  /** Top edge of the introduction copy. */
  top: number
  /** Clearance between the lettering and the copy, in the same vertical units. */
  gap: number
  /** On narrow viewports, how high the lettering may reach in the same units. The default keeps it under the dial. */
  ceiling?: number
  /** Where the ink sits inside the texture, in texels from the top-left corner. */
  ink: { left: number; bottom: number }
}

/** World z of the slab, 6 units in front of the opening camera. */
const SLAB_Z = -6
/** Slab width limits in world units. */
const MAX_WIDTH = 6.5
const MIN_WIDTH = 2.2
/** How far right of centre the slab may extend, as a fraction of the screen's half-width. */
const RIGHT_EDGE = { wide: 0.05, narrow: 0.9 }

/**
 * Places the name so its ink starts on the copy's left edge and its last
 * baseline sits `gap` above the copy's top, as seen by the opening camera.
 */
export function nameSlab(anchor: SlabAnchor): NameSlab {
  const rig = anchor.narrow ? RIG.narrow : RIG.wide
  // A screen-space length times this is a world-space length at the slab's depth.
  const toWorld = (SLAB_Z - CAMERA.startZ) / CAMERA.focal
  const { width: texW, height: texH } = NAME_TEXTURE
  const inkLeft = anchor.left * toWorld
  const rightLimit = (anchor.narrow ? RIGHT_EDGE.narrow : RIGHT_EDGE.wide) * anchor.aspect * toWorld
  const inkFraction = 1 - anchor.ink.left / texW
  // On a short portrait screen the width alone could put the first line through the dial.
  const aboveCopy = ((anchor.ceiling ?? 0) - anchor.top - anchor.gap) * toWorld * texW / texH
  const width = Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, anchor.narrow ? aboveCopy : Infinity, (rightLimit - inkLeft) / inkFraction))
  const height = width * texH / texW
  const inkBottom = CAMERA.y + (anchor.top + anchor.gap - rig.tilt) * toWorld
  return {
    pos: [
      inkLeft + width / 2 - (anchor.ink.left / texW) * width,
      inkBottom - height / 2 + (anchor.ink.bottom / texH) * height,
      SLAB_Z,
    ],
    size: [width, height],
  }
}

/** World position of the ink's bottom-left corner. The unit tests project it back to the screen. */
export function inkAnchor(slab: NameSlab, ink: { left: number; bottom: number }): [number, number, number] {
  const [w, h] = slab.size
  return [
    slab.pos[0] - w / 2 + (ink.left / NAME_TEXTURE.width) * w,
    slab.pos[1] + h / 2 - (ink.bottom / NAME_TEXTURE.height) * h,
    slab.pos[2],
  ]
}

/**
 * Exact separable Euclidean distance transform. Sweep each row for the
 * closest mark, then find the nearest row in each column. Two passes share
 * their scratch buffers, one for ink and one for the surrounding paper.
 */
export function signedDistanceField(mask: Uint8Array, width: number, height: number): Float32Array {
  const field = new Float32Array(mask.length)
  const horizontal = new Float32Array(mask.length)
  const rows = new Int32Array(height)
  const starts = new Float64Array(height)
  const far = 1e6

  for (const ink of [true, false]) {
    for (let start = 0; start < mask.length; start += width) {
      const end = start + width
      let last = -Infinity
      for (let i = start; i < end; i++) {
        if (!!mask[i] === ink) last = i
        horizontal[i] = i - last
      }
      last = Infinity
      for (let i = end - 1; i >= start; i--) {
        if (!horizontal[i]) last = i
        const dx = Math.min(horizontal[i], last - i)
        horizontal[i] = dx * dx
      }
    }
    for (let x = 0; x < width; x++) {
      // Row r contributes dx² + (y - r)². Keep the lower envelope of
      // these parabolas and the y at which each becomes the closest.
      let top = -1
      for (let r = 0; r < height; r++) {
        const cost = horizontal[r * width + x]
        if (cost === Infinity) continue
        let cross = -Infinity
        while (top >= 0) {
          const prev = rows[top]
          cross = .5 * (r + prev + (cost - horizontal[prev * width + x]) / (r - prev))
          if (cross > starts[top]) break
          top--
        }
        rows[++top] = r
        starts[top] = top ? cross : -Infinity
      }
      let nearest = 0
      for (let y = 0; y < height; y++) {
        const i = y * width + x
        if (!!mask[i] === ink) continue
        while (nearest < top && starts[nearest + 1] <= y) nearest++
        const row = rows[nearest]
        const dy = y - row
        const d = top < 0 ? far : Math.sqrt(horizontal[row * width + x] + dy * dy)
        field[i] = ink ? d : -d
      }
    }
  }
  return field
}

/** Packs the field into bytes: 128 is the surface, 0 and 255 are `NAME_SPREAD` texels away. */
export function encodeField(field: Float32Array): Uint8Array {
  const bytes = new Uint8Array(field.length)
  for (let i = 0; i < field.length; i++) {
    bytes[i] = Math.round(clamp01(0.5 + field[i] / (2 * NAME_SPREAD)) * 255)
  }
  return bytes
}
