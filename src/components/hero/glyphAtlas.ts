import { GLYPH_RAMP } from './world'

/**
 * Draws the glyphs of `ramp` into one row of cells, white on transparent, at
 * `scale` times the on-screen cell so the GPU can sample it crisply. Cells
 * follow the string's code points, so a glyph outside the BMP still takes one cell.
 * The hero passes its brightness ramp followed by the marks of its pine.
 */
export function buildGlyphAtlas(cellW: number, cellH: number, fontPx: number, scale = 3, ramp: string = GLYPH_RAMP): HTMLCanvasElement | null {
  const glyphs = Array.from(ramp)
  const canvas = document.createElement('canvas')
  const w = Math.ceil(cellW * scale)
  const h = Math.ceil(cellH * scale)
  canvas.width = w * glyphs.length
  canvas.height = h
  // The canvas is drawn once and uploaded as a texture. willReadFrequently keeps it in memory. An accelerated
  // canvas would rasterize the text on the GPU, and the upload would wait for that.
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  ctx.fillStyle = '#ffffff'
  ctx.font = `500 ${fontPx * scale}px "JetBrains Mono", "IBM Plex Mono", monospace`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  glyphs.forEach((glyph, i) => ctx.fillText(glyph, i * w + w / 2, h / 2))
  return canvas
}
