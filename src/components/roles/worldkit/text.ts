/**
 * A world's printed matter: one canvas that holds every label, dial, and sheet the world draws, uploaded as a single
 * texture. A world reserves a region with a function that paints it, then maps a plane or its own geometry onto it.
 *
 * Painting is the expensive part of a world's build: a board of hand-chalked code takes about 90 ms to rasterise.
 * So a region is not painted when it is reserved. The atlas paints its regions a few milliseconds per frame, after
 * the world's factory has returned, and hands the finished pixels to the texture once. The stage waits for that
 * (IslandScene.prepared) before it shows the world, so the print never pops in.
 *
 * The canvas is kept in memory, and the texture's source is its pixels read back as ImageData, top row first. The
 * texture holds them as plain bytes with no colour space, which uploads five times faster than an sRGB texture of
 * the same size, and the surface shader decodes them (studio.ts reads the texture's colour space).
 *
 * The site's fonts load from the network. Every region is painted again whenever a font finishes loading after
 * painting has begun, so lettering painted in a fallback face is corrected.
 *
 * The module ends with two helpers the worlds share: spaced lettering inside a region, and a batch of moving print quads.
 */
import * as THREE from 'three'

/** The site's type families, for canvas font strings. */
export const FONT = {
  mono: '"JetBrains Mono", "IBM Plex Mono", ui-monospace, monospace',
  display: '"Space Grotesk", -apple-system, "Helvetica Neue", sans-serif',
  sans: '"IBM Plex Sans", -apple-system, "Helvetica Neue", sans-serif',
} as const

/**
 * The web fonts the stacks above resolve to. IBM Plex Mono only stands in for JetBrains Mono, which index.html
 * preloads, and a project chapter loads another weight of it, so its loads do not count.
 */
const ATLAS_FACES: ReadonlySet<string> = new Set(['JetBrains Mono', 'Space Grotesk', 'IBM Plex Sans'])

export interface Region {
  /** The region's uv rectangle: u0 and v0 at its bottom left corner, u1 and v1 at its top right. */
  u0: number
  v0: number
  u1: number
  v1: number
  /** Its size in canvas pixels. */
  w: number
  h: number
}

/** Paints a region. It runs later than the call that reserved the region, and again if a font arrives late. */
export type Paint = (g: CanvasRenderingContext2D, w: number, h: number) => void

export interface Atlas {
  texture: THREE.Texture
  /** Reserves `w` by `h` canvas pixels for `paint` and returns the region. */
  draw(w: number, h: number, paint: Paint): Region
  /** Paints a region again with a new function, for print that changes. */
  repaint(region: Region, paint: Paint): void
  /**
   * A plane `width` world units wide with the region's proportions, facing +z, its uv on the region. `columns`
   * splits it across, for print that is tinted along its width.
   */
  plane(region: Region, width: number, columns?: number): THREE.PlaneGeometry
  /** Maps an existing geometry's 0 to 1 uv onto the region. */
  fit<G extends THREE.BufferGeometry>(geometry: G, region: Region): G
  /** Resolves once every region reserved so far is painted and the texture holds the result. */
  settle(): Promise<void>
  dispose(): void
}

/** Pixels left clear around every region, so a neighbour never bleeds in through the texture filter. */
const GUTTER = 4
/** Milliseconds of painting after which the atlas waits for the next frame. One region is never split. */
const SLICE = 8

interface Entry {
  region: Region
  x: number
  y: number
  paint: Paint
}

/**
 * Creates an atlas `width` by `height` canvas pixels. `onChange` runs when the texture changes after the first
 * settle (a late font, a repaint, a region reserved later), so the world can ask for a frame.
 */
export function createAtlas(width: number, height: number, onChange: () => void = () => undefined): Atlas {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const g = canvas.getContext('2d', { willReadFrequently: true })
  const texture = new THREE.Texture()
  texture.colorSpace = THREE.NoColorSpace
  texture.anisotropy = 8
  texture.generateMipmaps = true
  texture.minFilter = THREE.LinearMipmapLinearFilter
  // The pixels arrive top row first, so v runs down the canvas and a region's v0 is its lower edge.
  texture.flipY = false
  const entries: Entry[] = []
  const queue: Entry[] = []
  let waiting: (() => void)[] = []
  let shelfX = GUTTER
  let shelfY = GUTTER
  let shelfH = 0
  let disposed = false
  let pumping = false
  let settled = false

  const run = (entry: Entry) => {
    if (!g) return
    g.save()
    g.beginPath()
    g.rect(entry.x, entry.y, entry.region.w, entry.region.h)
    g.clip()
    g.clearRect(entry.x, entry.y, entry.region.w, entry.region.h)
    g.translate(entry.x, entry.y)
    // A paint that throws leaves its own region blank. The prints queued after it still paint, and settle resolves.
    try {
      entry.paint(g, entry.region.w, entry.region.h)
    } catch (error) {
      console.warn('[roles] a world\'s print failed to paint', error)
    }
    g.restore()
    // The canvas defers rasterising until the next read. Reading one pixel here rasterises this region within its
    // own slice, instead of every region at once in the commit.
    g.getImageData(entry.x, entry.y, 1, 1)
  }
  const commit = () => {
    if (!g) return
    texture.image = g.getImageData(0, 0, width, height)
    texture.needsUpdate = true
  }
  const pump = () => {
    if (disposed) return
    const began = performance.now()
    while (queue.length && performance.now() - began < SLICE) run(queue.shift()!)
    if (queue.length) {
      if (document.hidden) window.setTimeout(pump, 16)
      else requestAnimationFrame(pump)
      return
    }
    pumping = false
    commit()
    const changed = settled
    settled = true
    const resolve = waiting
    waiting = []
    resolve.forEach((done) => done())
    if (changed) onChange()
  }
  const start = () => {
    if (pumping || disposed || !queue.length) return
    pumping = true
    // The first slice waits for a frame too, so it never lengthens the task that asked for it.
    if (document.hidden) window.setTimeout(pump, 0)
    else requestAnimationFrame(pump)
  }
  // Text painted before its web font finished loading used a fallback face, so every region paints again when one of
  // the atlas's own faces loads after painting has begun. The project chapters load other faces while these worlds
  // are alive, and those change nothing here.
  const repaintForFonts = (event: FontFaceSetLoadEvent) => {
    if (disposed || (!settled && !pumping)) return
    // A browser that does not list the loaded faces gives no way to tell, so the regions paint again.
    const faces = event.fontfaces ?? []
    if (faces.length && !faces.some(({ family }) => ATLAS_FACES.has(family.replace(/["']/g, '')))) return
    queue.push(...entries.filter((entry) => !queue.includes(entry)))
    start()
  }
  document.fonts?.addEventListener('loadingdone', repaintForFonts)

  return {
    texture,
    draw(w, h, paint) {
      if (shelfX + w + GUTTER > width) {
        shelfX = GUTTER
        shelfY += shelfH + GUTTER
        shelfH = 0
      }
      if (shelfY + h + GUTTER > height) console.warn('[roles] a world\'s print atlas is full')
      const x = shelfX
      const y = shelfY
      shelfX += w + GUTTER
      shelfH = Math.max(shelfH, h)
      const region: Region = { u0: x / width, u1: (x + w) / width, v0: (y + h) / height, v1: y / height, w, h }
      const entry = { region, x, y, paint }
      entries.push(entry)
      queue.push(entry)
      // A region reserved after the first settle (data that arrived late) starts its own painting.
      if (settled) queueMicrotask(start)
      return region
    },
    repaint(region, paint) {
      const entry = entries.find((candidate) => candidate.region === region)
      if (!entry) return
      entry.paint = paint
      if (!queue.includes(entry)) queue.push(entry)
      if (settled) queueMicrotask(start)
    },
    plane(region, planeWidth, columns = 1) {
      const geometry = new THREE.PlaneGeometry(planeWidth, (planeWidth * region.h) / region.w, columns, 1)
      return this.fit(geometry, region)
    },
    fit(geometry, region) {
      const uv = geometry.getAttribute('uv') as THREE.BufferAttribute
      for (let i = 0; i < uv.count; i++) uv.setXY(i, region.u0 + uv.getX(i) * (region.u1 - region.u0), region.v0 + uv.getY(i) * (region.v1 - region.v0))
      uv.needsUpdate = true
      return geometry
    },
    settle() {
      if (!queue.length && !pumping) return Promise.resolve()
      return new Promise((resolve) => {
        waiting.push(resolve)
        start()
      })
    },
    dispose() {
      disposed = true
      document.fonts?.removeEventListener('loadingdone', repaintForFonts)
      // A settle still waiting resolves, so nothing that awaits the world hangs.
      waiting.forEach((done) => done())
      waiting = []
      texture.dispose()
    },
  }
}

export interface SpacedOptions {
  /** The space between characters as a share of the font size, 0.14 by default. */
  tracking?: number
  /** The font's weight and family, 600 and FONT.mono by default. */
  weight?: number
  family?: string
  /** `center` centres the line on x, which is the default. `left` starts it at x, and `right` ends it there. */
  align?: 'center' | 'left' | 'right'
}

/**
 * Fills `text` one character at a time in the current fill style, in a `size` pixel font centred vertically on y,
 * with an even space between characters: the spaced lettering of a plate, a label, or a title card.
 */
export function fillSpaced(g: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, { tracking = 0.14, weight = 600, family = FONT.mono, align = 'center' }: SpacedOptions = {}) {
  g.font = `${weight} ${size}px ${family}`
  g.textBaseline = 'middle'
  g.textAlign = 'left'
  const gap = size * tracking
  const widths = Array.from(text, (c) => g.measureText(c).width)
  const length = widths.reduce((sum, w) => sum + w, 0) + gap * (text.length - 1)
  let at = align === 'left' ? x : align === 'right' ? x - length : x - length / 2
  Array.from(text).forEach((c, i) => {
    g.fillText(c, at, y)
    at += widths[i] + gap
  })
}

/** A batch of print quads in one geometry, for glyphs or words that move or change region while the world runs. */
export interface Quads {
  geometry: THREE.BufferGeometry
  /** Four vertex colours per quad, white at first. */
  color: THREE.BufferAttribute
  /** Sets quad `q`'s corners: (x0, y0) at its lower left and (x1, y1) at its upper right, at depth z. */
  setRect(q: number, x0: number, y0: number, x1: number, y1: number, z: number): void
  /** Sets the uv rectangle quad `q` shows: (u0, v0) at its lower left corner and (u1, v1) at its upper right. */
  setUv(q: number, u0: number, v0: number, u1: number, v1: number): void
}

/** Creates `count` quads facing +z. Each starts as a point at the origin, so it draws nothing until it is placed. */
export function createQuads(count: number): Quads {
  const position = new THREE.BufferAttribute(new Float32Array(count * 12), 3).setUsage(THREE.DynamicDrawUsage)
  const uv = new THREE.BufferAttribute(new Float32Array(count * 8), 2).setUsage(THREE.DynamicDrawUsage)
  const color = new THREE.BufferAttribute(new Float32Array(count * 12).fill(1), 3)
  const normal = new THREE.BufferAttribute(new Float32Array(count * 12), 3)
  const index: number[] = []
  for (let q = 0; q < count; q++) {
    for (let k = 0; k < 4; k++) normal.setXYZ(q * 4 + k, 0, 0, 1)
    index.push(q * 4, q * 4 + 1, q * 4 + 2, q * 4, q * 4 + 2, q * 4 + 3)
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', position)
  geometry.setAttribute('uv', uv)
  geometry.setAttribute('color', color)
  geometry.setAttribute('normal', normal)
  geometry.setIndex(index)
  return {
    geometry,
    color,
    setRect(q, x0, y0, x1, y1, z) {
      position.setXYZ(q * 4, x0, y0, z)
      position.setXYZ(q * 4 + 1, x1, y0, z)
      position.setXYZ(q * 4 + 2, x1, y1, z)
      position.setXYZ(q * 4 + 3, x0, y1, z)
      position.needsUpdate = true
    },
    setUv(q, u0, v0, u1, v1) {
      uv.setXY(q * 4, u0, v0)
      uv.setXY(q * 4 + 1, u1, v0)
      uv.setXY(q * 4 + 2, u1, v1)
      uv.setXY(q * 4 + 3, u0, v1)
      uv.needsUpdate = true
    },
  }
}
