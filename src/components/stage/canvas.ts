/**
 * What the stage renderers share outside the WebGL helpers in gpu.ts: frame pacing and boot timing, the glyph cells
 * and their atlas (TeardownCanvas, ChapterCanvas, and RolesStage), and the copy mask (the two project canvases).
 */
import * as THREE from 'three'
import { buildGlyphAtlas } from '../hero/glyphAtlas'
import { CHAPTER_RAMP } from './glsl'
import { actAt, actCopyRide, type ActWindow } from './timeline'

/** rAF timestamps jitter by a millisecond or two, so a frame counts as due this much before its interval ends. */
export const FRAME_SLACK = 3
/** Milliseconds a stage that wants its product target waits for an idle period before allocating it anyway. */
export const RESERVE_TIMEOUT = 200
/** The longest a project stage's build waits for the scroll to rest on the home page, ms. */
export const BUILD_WAIT = 500
/**
 * Milliseconds of a project stage's load-in formation, which forms the centrepiece and the room from glyphs when the
 * canvas becomes ready after the scroll has already passed the start of the arrival's formation.
 */
export const FORM_MS = 1400

/**
 * Glyph cells, about 5.7 by 7.5 CSS px on wide screens and 4.2 by 5.5 on phones. The width is the font's advance.
 * The font is 1.28 times its row, so a lowercase glyph's body fills about 70% of the row and a capital nearly all
 * of it, and neighbouring rows close into a picture. A font the size of its row or smaller leaves a gap between
 * rows that reads as scanlines and collapses the room into stripes. The tallest glyphs (#, %, @) lose a sliver at
 * the top and bottom of their atlas cell, which the picture never shows.
 */
const CELL = { wide: { fontPx: 9.6, height: 7.5 }, narrow: { fontPx: 7, height: 5.5 } }
const FONT_FAMILY = '"JetBrains Mono", "IBM Plex Mono", monospace'

type Uniforms = Record<string, THREE.IUniform>

/** A stage's glyph cell size and the atlas of CHAPTER_RAMP drawn at it. */
export interface GlyphCells {
  /**
   * Sizes the cell for the stage's width class and pixel ratio in whole device px, so every glyph lands on the same
   * pixel phase and stays crisp, and writes it to uCell. The atlas, and its upload, is rebuilt into uAtlas only when
   * the cell, the pixel ratio, or the font size changed, so a resize that keeps the glyphs (opening a journey, for
   * example) keeps the atlas.
   */
  apply(narrow: boolean, pixelRatio: number): void
  /** Rebuilds the atlas at the next apply. A fallback font can have the web font's cell metrics but other glyphs. */
  invalidate(): void
  dispose(): void
}

/** The glyph cells of the materials whose `uniforms` draw glyphs: uCell and uAtlas in each. */
export function createGlyphCells(uniforms: readonly Uniforms[]): GlyphCells {
  const context = document.createElement('canvas').getContext('2d')
  let atlas: THREE.CanvasTexture | null = null
  let key = ''
  return {
    apply(narrow, pixelRatio) {
      const cell = narrow ? CELL.narrow : CELL.wide
      if (context) context.font = `500 ${cell.fontPx}px ${FONT_FAMILY}`
      const advance = context?.measureText('M').width || cell.fontPx * 0.6
      const cellW = Math.max(2, Math.round(advance * pixelRatio))
      const cellH = Math.max(3, Math.round(cell.height * pixelRatio))
      for (const u of uniforms) u.uCell.value.set(cellW, cellH)
      const next = `${cellW}:${cellH}:${pixelRatio}:${cell.fontPx}`
      if (next === key) return
      const glyphs = buildGlyphAtlas(cellW / pixelRatio, cellH / pixelRatio, cell.fontPx, Math.ceil(pixelRatio * 2), CHAPTER_RAMP)
      if (!glyphs) return
      atlas?.dispose()
      atlas = new THREE.CanvasTexture(glyphs)
      atlas.flipY = false
      atlas.generateMipmaps = false
      atlas.minFilter = THREE.LinearFilter
      for (const u of uniforms) u.uAtlas.value = atlas
      key = next
    },
    invalidate() {
      key = ''
    },
    dispose() {
      atlas?.dispose()
    },
  }
}

/** The composite's copy shade, which darkens the room behind the active act's copy so the copy reads over it. */
export interface CopyMask {
  /**
   * Measures the rail's left and right edges and its top in stage CSS px, and its act blocks in act order. The rail's
   * rect is independent of the active act, since the acts ride inside it on --copy-y. Run on resize and on the frame
   * after each act change, so a layout change that coincides with an act boundary is picked up.
   */
  measure(): void
  /** Drops the cached ink widths, for a change to the copy's content or layout. */
  clearInk(): void
  /**
   * Writes uCopyMask and uCopyNarrow for one frame, in device px. Phones shade from the rail's top down. Wide stages
   * shade the active act's block where the stage component rides it this frame (actCopyRide), out to the right edge
   * of the block's ink rather than the rail's, so the room right of a short act's copy keeps its glyphs. The shade
   * fades with the block's opacity, so an act with no copy shades nothing. offsetTop and offsetHeight exclude the
   * ride's transform, so the ride's y is added here. The draw runs before the stage component's writes for the
   * frame, so the reads find layout clean.
   */
  apply(windows: readonly ActWindow[], progress: number, narrow: boolean, stageH: number, pixelRatio: number): void
}

/**
 * The copy mask of the `.teardown__rail` in `stage`. With `cacheInk`, each block's ink width is measured once until
 * measure or clearInk drops it, and the caller must clear it when the copy changes. Without it the ink is measured
 * every frame, which follows a readout that grows as it types.
 */
export function createCopyMask(stage: HTMLElement, uniforms: Uniforms, cacheInk: boolean): CopyMask {
  const range = document.createRange()
  const inkWidths = new Map<HTMLElement, number>()
  let rail: { left: number; right: number; top: number } | null = null
  let blocks: HTMLElement[] = []

  /**
   * Right edge of a copy block's ink, CSS px from the block's left edge. A line is a block box as wide as the rail,
   * so a child counts its contents (a line's text runs, a list's item boxes) and, when it is narrower than the
   * block, its own border box, which takes in the readout panel's padding. The ride moves a block only vertically,
   * so differences of client x are exact.
   */
  const inkRight = (block: HTMLElement) => {
    const cached = cacheInk ? inkWidths.get(block) : undefined
    if (cached !== undefined) return cached
    const left = block.getBoundingClientRect().left
    let right = 0
    for (const child of Array.from(block.children) as HTMLElement[]) {
      if (child.offsetWidth < block.clientWidth) right = Math.max(right, child.getBoundingClientRect().right - left)
      range.selectNodeContents(child)
      right = Math.max(right, range.getBoundingClientRect().right - left)
    }
    if (cacheInk) inkWidths.set(block, right)
    return right
  }

  return {
    measure() {
      inkWidths.clear()
      const railEl = stage.querySelector<HTMLElement>('.teardown__rail')
      const rect = railEl?.getBoundingClientRect()
      blocks = railEl ? (Array.from(railEl.children) as HTMLElement[]) : []
      if (!rect || !rect.width || !rect.height) { rail = null; return }
      const stageRect = stage.getBoundingClientRect()
      rail = { left: rect.left - stageRect.left, right: rect.right - stageRect.left, top: rect.top - stageRect.top }
    },
    clearInk() {
      inkWidths.clear()
    },
    apply(windows, progress, narrow, stageH, pixelRatio) {
      uniforms.uCopyNarrow.value = narrow ? 1 : 0
      if (!rail) { uniforms.uCopyMask.value.set(0, 0, 0, 0); return }
      if (narrow) { uniforms.uCopyMask.value.set(rail.right * pixelRatio, rail.top * pixelRatio, 0, 1); return }
      const act = actAt(windows, progress).index
      const block = blocks[act]
      const ride = actCopyRide(windows, act, progress)
      const blockH = block?.offsetHeight ?? 0
      const top = rail.top + (block?.offsetTop ?? 0) + ride.y * stageH
      const right = block && blockH > 0 && ride.opacity > 0 ? rail.left + inkRight(block) : rail.right
      uniforms.uCopyMask.value.set(right * pixelRatio, top * pixelRatio, (top + blockH) * pixelRatio, blockH > 0 ? ride.opacity : 0)
    },
  }
}
