import { useEffect, useRef } from 'react'
import { createFollowGate, refreshInterval } from '../../utils/pacing'
import { beginPrograms, createTexture, uniformsOf, type PendingPrograms } from './gl'
import { buildGlyphAtlas } from './glyphAtlas'
import { NAME_SPREAD, NAME_TEXTURE, nameSlab } from './nameField'
import { buildNameField } from './nameTexture'
import { PRESS_PUSH, PULL_DEPTH, PULL_RADIUS, createPointerFx, easeGlow, easeLook, easePull, pressAt, pullMoving } from './pointerFx'
import { GLYPHS, SCENE, VERTEX } from './shaders'
import { ATLAS_GLYPHS, GLYPH_RAMP, PINE_SIZE, cameraAt, flightProgress, gateway, gridFor, inkScale, pineCell, pineSpot, sceneProgress, arrivalProgress, smoothstep, type Grid } from './world'
import { coveredBySketchbook, onSketchbookCover, setHeroCovering } from './heroCover'
import { onScroll as onScrollFrame, pageScrollY } from '../../scroll/scrollSignal'
import { lenisRef } from '../../scroll/lenisRef'

/**
 * Glyph size and row height of the character grid, in CSS pixels. The narrow
 * layout's width limits the size of the lettering, so it uses a finer grid to
 * give the name enough rows to stay legible.
 */
const CELL = { wide: { fontPx: 8, height: 10 }, narrow: { fontPx: 5.5, height: 6.5 } }
type Cell = (typeof CELL)['wide']
/** Clearance between the lettering and the introduction, in CSS pixels. */
const NAME_GAP = 55
const FONT_FAMILY = '"JetBrains Mono", "IBM Plex Mono", monospace'
/** rAF timestamps jitter by a millisecond or two, so a frame counts as due this much before its interval ends. */
const FRAME_SLACK = 3
/** How far the sketchbook button reaches past the pine on each side, in character cells. */
const PINE_MARGIN = { cols: 2, rows: 1 }
/** Smallest width and height of the sketchbook button, in CSS pixels. */
const PINE_MIN_HIT = 32

interface AsciiWorldProps {
  /** Lines of the name separated by newlines. The scene draws them as a slab of lettering. */
  title: string
}

interface WorldHost {
  gl: WebGL2RenderingContext
  canvas: HTMLCanvasElement
  /** The terminal sheet that holds the canvas. */
  wrap: HTMLElement
  /** The hero section, whose height is the scroll distance of the camera's flight. */
  track: HTMLElement
  title: string
  linking: PendingPrograms
  /** Switches the hero to its static layout. */
  fallback: () => void
}

/**
 * Builds the world on the linked programs and runs it. Returns its teardown, or null after falling back.
 *
 * Scroll and pointer motion steer the camera. Each new view renders at one texel per cell.
 * The glyph pass reuses that texture for local pulls and clicks while the camera is still.
 */
function startWorld({ gl, canvas, wrap, track, title, linking, fallback }: WorldHost): (() => void) | null {
  let scene: WebGLProgram | undefined
  let glyphs: WebGLProgram | undefined
  let sceneTexture: WebGLTexture | undefined
  let atlasTexture: WebGLTexture | undefined
  let nameTexture: WebGLTexture | undefined
  let framebuffer: WebGLFramebuffer | null = null
  const disposeGL = () => {
    gl.deleteFramebuffer(framebuffer)
    if (sceneTexture) gl.deleteTexture(sceneTexture)
    if (atlasTexture) gl.deleteTexture(atlasTexture)
    if (nameTexture) gl.deleteTexture(nameTexture)
    if (scene) gl.deleteProgram(scene)
    if (glyphs) gl.deleteProgram(glyphs)
  }
  try {
    const linked = linking.finish()
    scene = linked[0]
    glyphs = linked[1]
    sceneTexture = createTexture(gl, gl.NEAREST)
    atlasTexture = createTexture(gl, gl.LINEAR)
    nameTexture = createTexture(gl, gl.LINEAR)
    framebuffer = gl.createFramebuffer()
    if (!framebuffer) throw new Error('Unable to allocate hero framebuffer')
  } catch (error) {
    console.warn('[hero] Falling back to static gateway', error)
    disposeGL()
    fallback()
    setHeroCovering(false)
    return null
  }
  const sceneU = uniformsOf(gl, scene, ['uGrid', 'uGate', 'uPine', 'uCamera', 'uLook', 'uProgress', 'uAspect', 'uName', 'uNamePos', 'uNameSize', 'uNameSpread', 'uNameOpacity'] as const)
  const glyphU = uniformsOf(gl, glyphs, ['uScene', 'uAtlas', 'uGrid', 'uCell', 'uOffset', 'uGlyphs', 'uAtlasCells', 'uPineGlow', 'uPointer', 'uPull', 'uPullRadius', 'uPullDepth', 'uPress', 'uPressPush'] as const)
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, sceneTexture, 0)
  gl.bindFramebuffer(gl.FRAMEBUFFER, null)

  const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
  const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)')
  let reduced = motionQuery.matches
  let grid: Grid | null = null
  let dpr = 1
  let raf = 0
  let disposed = false
  let lost = false
  let lastPaint = 0
  let trackHeight = 1
  let viewportWidth = 1
  let viewportHeight = 1
  let trackTop = 0
  let scrollY = window.scrollY
  let progress = 0
  let covered = coveredBySketchbook()
  let visible = true
  let nameOpacity = 1
  /** The next section has started to arrive, so the stage no longer lines up with the fixed sheet. */
  let arriving = false
  let needsPaint = false
  /** The progress the last painted frame showed. */
  let paintedProgress = -1
  let lastFrame = 0
  /** The animation frame before this one painted. */
  let paintedLast = false
  const keepsUp = createFollowGate()
  let narrow = false
  let slab: ReturnType<typeof nameSlab> | null = null
  let nameKey = ''
  let atlasKey = ''
  let nameInk: { left: number; bottom: number } | null = null
  // Whether the terminal sheet is position: fixed (CSS pins it to the section
  // on short or reduced-motion layouts) and whether it currently hides the page.
  let fixedTerminal = false
  let covering = true
  let ready = false
  let gate = gateway(1, false)
  const fx = createPointerFx()
  // Dev builds expose the pointer state for inspection.
  if (import.meta.env.DEV) (window as Window & { __heroFx?: unknown }).__heroFx = fx
  // The way into the sketchbook is a small pine in the scene. The button over it is invisible and follows the
  // pine's cells. `pineAt` is the cell under the pine's foot that the button was last moved to. `pineBox` is the
  // button's centre and size in CSS pixels from the sheet's top left corner. Both are null while the pine is off
  // the sheet.
  const portal = track.querySelector<HTMLButtonElement>('.hero__gate')
  let pine = pineSpot(1, false)
  let pineAt: { col: number; row: number } | null = null
  let pineBox: { x: number; y: number; width: number; height: number } | null = null
  /** A fine pointer has moved over the page since the world last stopped. */
  let pointerOn = false
  const copy = track.querySelector<HTMLElement>('.hero__copy')
  const titleLines = title.split('\n').filter(Boolean)
  const fonts: FontFaceSet | undefined = document.fonts
  // The webfont stylesheet can arrive after the world has started. Until it does the family has no @font-face
  // rule, and for such a family fonts.check() is true and fonts.load() resolves at once without loading anything.
  // So the faces count as ready only once the rule exists.
  const knowsFaces = () => {
    if (!fonts) return false
    for (const face of fonts) if (face.family.includes('JetBrains Mono')) return true
    return false
  }
  let facesKnown = knowsFaces()

  const stop = () => {
    cancelAnimationFrame(raf)
    raf = 0
    paintedLast = false
    fx.press = null
    fx.targetPull = fx.pull = 0
    fx.targetGlow = fx.glow = 0
    fx.lookX = fx.lookY = 0
    pointerOn = false
    paintedProgress = -1
  }
  // Custom properties last written to the track. Scroll events keep arriving below the hero, where the values no
  // longer change, so an unchanged value is not written again.
  const written = new Map<string, string>()
  const setVar = (name: string, value: string) => {
    if (written.get(name) === value) return
    written.set(name, value)
    track.style.setProperty(name, value)
  }
  const updatePresentation = () => {
    const y = Math.max(0, scrollY - trackTop)
    // Short and reduced-motion layouts are a single screen with no camera travel (see hero.css).
    const stationary = reduced || lost || viewportHeight <= 650
    const travel = stationary ? 0 : sceneProgress(y, trackHeight, viewportHeight)
    const arrival = stationary ? 0 : arrivalProgress(y, trackHeight, viewportHeight)
    progress = flightProgress(travel, arrival, trackHeight / viewportHeight - 1)
    arriving = arrival > 0
    nameOpacity = 1 - smoothstep((travel - .065) / .26)
    // Until the next section arrives, the fixed terminal is an opaque sheet over the whole viewport, and the page
    // background beneath it can stop painting. It does not cover on short or reduced-motion layouts, where CSS
    // pins it to the section, or while a collapsed phone toolbar leaves a strip of page below it. The visual
    // viewport keeps fractional heights under browser zoom, where innerHeight rounds. Reading it flushes pending
    // style and layout, so it is read before the writes below, and only when every other condition holds.
    const covers = trackHeight > 0 && fixedTerminal && !lost && !reduced && arrival === 0
      && viewportHeight + 0.01 >= (window.visualViewport?.height ?? window.innerHeight)
    setVar('--hero-scene-opacity', String(1 - smoothstep(arrival)))
    setVar('--hero-copy-opacity', String(nameOpacity))
    // The faded copy is inert, so it cannot be focused or selected. Setting inert to its current value still
    // rewrites the attribute and restyles the copy, so it is written only when it changes.
    const inert = nameOpacity < .05
    if (copy && copy.inert !== inert) copy.inert = inert
    visible = y < trackHeight && scrollY + viewportHeight > trackTop
    if (covers !== covering) {
      covering = covers
      setHeroCovering(covering)
    }
  }

  // Top edge of the sheet in the viewport. A fixed sheet stays at the top, and a sheet pinned to the section
  // scrolls with the page.
  const sheetTop = () => (fixedTerminal ? 0 : trackTop - scrollY)
  const overPine = () => {
    if (!pointerOn || !pineBox) return false
    const y = viewportHeight - fx.y - sheetTop()
    return Math.abs(fx.x - pineBox.x) <= pineBox.width / 2 && Math.abs(y - pineBox.y) <= pineBox.height / 2
  }
  // Keep the button over the pine's cells. It is hidden while the trunk's column or every row of the pine is off
  // the sheet, once the camera has passed the pine, and while the next section arrives.
  const placePine = (camera: ReturnType<typeof cameraAt>) => {
    if (!portal || !grid) return
    const foot = arriving ? null : pineCell(pine, camera, fx.lookX, fx.lookY, grid)
    if (!foot || foot.col < 0 || foot.col >= grid.cols || foot.row >= grid.rows || foot.row + PINE_SIZE.rows <= 0) {
      pineAt = pineBox = null
      if (!portal.hidden) portal.hidden = true
      return
    }
    // The pine moves a whole cell at a time, so most frames leave the button where it is.
    if (pineAt && pineAt.col === foot.col && pineAt.row === foot.row) return
    pineAt = foot
    pineBox = {
      x: grid.offsetX + (foot.col + .5) * grid.cellW,
      y: viewportHeight - grid.offsetY - (foot.row + PINE_SIZE.rows / 2) * grid.cellH,
      width: Math.max(PINE_MIN_HIT, (PINE_SIZE.cols + 2 * PINE_MARGIN.cols) * grid.cellW),
      height: Math.max(PINE_MIN_HIT, (PINE_SIZE.rows + 2 * PINE_MARGIN.rows) * grid.cellH),
    }
    portal.hidden = false
    portal.style.left = pineBox.x + 'px'
    portal.style.top = pineBox.y + 'px'
    portal.style.width = pineBox.width + 'px'
    portal.style.height = pineBox.height + 'px'
  }

  const draw = (now: number) => {
    raf = 0
    if (disposed || lost || covered || !visible || document.hidden || !grid) return
    // Sleep between inputs. When a slower GPU misses consecutive frames,
    // skip the intermediate view, but always paint the last input.
    const holds = keepsUp(now, now - lastFrame, paintedLast)
    lastFrame = now
    if (!needsPaint) { paintedLast = false; return }
    paintedLast = reduced || holds || now - lastPaint >= refreshInterval() * 2 - FRAME_SLACK
    if (!paintedLast) { raf = requestAnimationFrame(draw); return }
    const dt = lastPaint ? Math.min(.04, (now - lastPaint) / 1000) : 1 / 60
    lastPaint = now

    // The pointer steers the view independently of the scroll path, so the
    // same movement pans the same distance even as the arch fills the screen.
    const looking = !reduced && easeLook(fx, dt, viewportWidth, viewportHeight)
    if (paintedProgress !== progress || looking) {
      paintedProgress = progress
      const camera = cameraAt(progress, gate, narrow)
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
      gl.viewport(0, 0, grid.cols, grid.rows)
      gl.useProgram(scene!)
      placePine(camera)
      gl.uniform4f(sceneU.uCamera, camera.x, camera.y, camera.z, camera.tilt)
      gl.uniform2f(sceneU.uLook, fx.lookX, fx.lookY)
      gl.uniform1f(sceneU.uProgress, progress)
      gl.uniform1f(sceneU.uNameOpacity, slab ? nameOpacity : 0)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    }

    // Pass 2: glyphs onto the canvas, displaced by the pointer pull and the press.
    gl.viewport(0, 0, canvas.width, canvas.height)
    gl.useProgram(glyphs!)
    if (!reduced) easePull(fx, dt)
    // The pine warms while the pointer is over its button. Reduced motion switches it without the ease.
    fx.targetGlow = overPine() ? 1 : 0
    let glowing = false
    if (reduced) fx.glow = fx.targetGlow
    else glowing = easeGlow(fx, dt)
    const press = reduced ? { x: 0, y: 0, radius: 0, strength: 0 } : pressAt(fx, now / 1000)
    gl.uniform2f(glyphU.uPointer, fx.px * dpr, fx.py * dpr)
    gl.uniform1f(glyphU.uPull, reduced ? 0 : fx.pull)
    gl.uniform1f(glyphU.uPineGlow, fx.glow)
    gl.uniform4f(glyphU.uPress, press.x * dpr, press.y * dpr, press.radius * dpr, press.strength)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    if (fx.press && now / 1000 - fx.press.startedAt > .9) fx.press = null
    needsPaint = !reduced && (looking || pullMoving(fx) || !!fx.press || glowing)
    // Sample the frame immediately after a paint. Sparse wheel events
    // otherwise look like dropped frames and incorrectly halve the rate.
    if (!reduced) raf = requestAnimationFrame(draw)
    // Adding a class the track already has still rewrites the attribute, so the first painted frame adds it once.
    if (!ready) {
      ready = true
      track.classList.add('hero--ready')
    }
  }
  const start = () => {
    if (!visible || covered || document.hidden || lost || disposed) return
    needsPaint = true
    if (!raf) raf = requestAnimationFrame(draw)
  }
  const uploadName = () => {
    // Rebuild only when the lettering or the loaded typeface changes.
    const fontReady = fonts ? facesKnown && fonts.check('700 12px "JetBrains Mono"') : true
    const key = `${title}|${fontReady}`
    if (key === nameKey) return
    const field = buildNameField(titleLines, FONT_FAMILY)
    if (!field) return
    nameKey = key
    nameInk = field.ink
    gl.activeTexture(gl.TEXTURE2)
    gl.bindTexture(gl.TEXTURE_2D, nameTexture!)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, field.width, field.height, 0, gl.RED, gl.UNSIGNED_BYTE, field.bytes)
  }
  const uploadAtlas = (cellW: number, cell: Cell) => {
    // The atlas is a function of the cell, its scale, and the faces its glyphs are drawn in. A face that loads later
    // can change the glyphs without changing the cell, so the key holds each family's loaded state, and
    // onFontsLoaded clears it for every other face. Without the font set the atlas is rebuilt every time.
    const atlasScale = Math.ceil(dpr * 2)
    const faces = fonts ? `${fonts.check('500 12px "JetBrains Mono"', ATLAS_GLYPHS)}:${fonts.check('500 12px "IBM Plex Mono"', ATLAS_GLYPHS)}` : ''
    const key = `${cellW}:${cell.height}:${cell.fontPx}:${atlasScale}:${faces}`
    if (fonts && key === atlasKey) return
    const atlas = buildGlyphAtlas(cellW, cell.height, cell.fontPx, atlasScale, ATLAS_GLYPHS)
    if (!atlas) return
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, atlasTexture!)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas)
    atlasKey = key
  }
  const measure = () => {
    if (disposed || lost) return
    const { width, height } = wrap.getBoundingClientRect()
    if (!width || !height) {
      // A journey page hides the hero (display: none). Its last measured track would still read as on screen
      // over the chapter's first viewports, so a zero size marks it unseen until it returns at full size.
      trackHeight = 0
      updatePresentation()
      return
    }
    viewportWidth = width
    viewportHeight = height
    fixedTerminal = getComputedStyle(wrap).position === 'fixed'
    // Stacking depends on the room above the name. A landscape phone needs the side-by-side shot.
    narrow = width / height < .82
    const small = width < 768 || height < 520
    const cell = small ? CELL.narrow : CELL.wide
    trackHeight = track.offsetHeight
    trackTop = track.getBoundingClientRect().top + window.scrollY
    dpr = inkScale(width, height, window.devicePixelRatio || 1)
    const pixelWidth = Math.round(width * dpr)
    const pixelHeight = Math.round(height * dpr)
    if (canvas.width !== pixelWidth) canvas.width = pixelWidth
    if (canvas.height !== pixelHeight) canvas.height = pixelHeight
    const ctx = document.createElement('canvas').getContext('2d')
    if (ctx) ctx.font = `500 ${cell.fontPx}px ${FONT_FAMILY}`
    const cellW = ctx?.measureText('M').width || cell.fontPx * .6
    const previousGrid = grid
    grid = gridFor(width, height, cellW, cell.height)
    gate = gateway(width / height, narrow)
    pine = pineSpot(width / height, narrow)
    pineAt = null
    gl.useProgram(scene!)
    gl.uniform4f(sceneU.uGate, gate.x, gate.y, gate.z, gate.scale)
    gl.uniform2f(sceneU.uPine, pine[0], pine[2])
    gl.uniform2f(sceneU.uGrid, grid.cols, grid.rows)
    gl.uniform1f(sceneU.uAspect, (grid.cols * grid.cellW) / (grid.rows * grid.cellH))
    gl.uniform1i(sceneU.uName, 2)
    uploadName()
    // The lettering lands on the introduction's left edge, just above its first line. The copy's position is
    // converted from CSS pixels to the camera's screen space (see SlabAnchor).
    const copyLeft = copy ? copy.offsetLeft : width * .06
    const copyTop = copy ? copy.offsetTop : height * .62
    slab = !nameInk ? null : nameSlab({
      narrow,
      aspect: width / height,
      left: (copyLeft / width * 2 - 1) * (width / height),
      top: 1 - 2 * copyTop / height,
      gap: 2 * Math.min(NAME_GAP, .068 * height) / height,
      ink: nameInk,
    })
    if (slab) {
      gl.uniform3f(sceneU.uNamePos, slab.pos[0], slab.pos[1], slab.pos[2])
      gl.uniform2f(sceneU.uNameSize, slab.size[0], slab.size[1])
      gl.uniform1f(sceneU.uNameSpread, 2 * NAME_SPREAD * slab.size[0] / NAME_TEXTURE.width)
    }
    if (previousGrid?.cols !== grid.cols || previousGrid.rows !== grid.rows) {
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, sceneTexture!)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, grid.cols, grid.rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    }
    uploadAtlas(cellW, cell)
    gl.useProgram(glyphs!)
    gl.uniform1i(glyphU.uScene, 0)
    gl.uniform1i(glyphU.uAtlas, 1)
    gl.uniform2f(glyphU.uGrid, grid.cols, grid.rows)
    gl.uniform2f(glyphU.uCell, grid.cellW * dpr, grid.cellH * dpr)
    gl.uniform2f(glyphU.uOffset, grid.offsetX * dpr, grid.offsetY * dpr)
    gl.uniform1f(glyphU.uGlyphs, GLYPH_RAMP.length)
    gl.uniform1f(glyphU.uAtlasCells, ATLAS_GLYPHS.length)
    gl.uniform1f(glyphU.uPullRadius, PULL_RADIUS * dpr)
    gl.uniform1f(glyphU.uPullDepth, PULL_DEPTH * dpr)
    gl.uniform1f(glyphU.uPressPush, PRESS_PUSH * dpr)
    paintedProgress = -1
    scrollY = window.scrollY
    updatePresentation()
    lastPaint = 0
    start()
  }
  const onScroll = () => {
    if (lenisRef.current?.isScrolling === 'smooth') return
    scrollY = pageScrollY()
    updatePresentation()
    if (!visible) stop()
    else if (progress !== paintedProgress) start()
  }
  // Follow Lenis when it writes the page position. Waiting for the native
  // event here would leave the arch one frame behind the incoming section.
  const stopWatchingScroll = onScrollFrame((_, __, time, position) => {
    if (!lenisRef.current || position === scrollY) return
    scrollY = position
    updatePresentation()
    if (!visible) { stop(); return }
    if (progress === paintedProgress) return
    cancelAnimationFrame(raf)
    needsPaint = true
    draw(time)
  })
  const onPointer = (event: PointerEvent) => {
    if (covered || !visible || !finePointer.matches || event.pointerType === 'touch') return
    fx.x = event.clientX
    fx.y = viewportHeight - event.clientY
    pointerOn = true
    if (reduced) {
      // Reduced motion has no pull and no pan, so the only reason to paint is the pine changing its glow.
      if ((overPine() ? 1 : 0) !== fx.glow) start()
      return
    }
    fx.targetPull = 1
    start()
  }
  const onPointerLeave = () => {
    fx.targetPull = 0
    pointerOn = false
    if (fx.pull || fx.glow) start()
  }
  const onPress = (event: PointerEvent) => {
    // A finger landing to start a scroll should not kick the lettering.
    if (reduced || covered || !visible || event.pointerType === 'touch' || event.button !== 0) return
    if (event.target instanceof Element && event.target.closest('a,button,input')) return
    fx.press = { x: event.clientX, y: viewportHeight - event.clientY, startedAt: performance.now() / 1000 }
    start()
  }
  const onLost = (event: Event) => {
    event.preventDefault()
    lost = true
    stop()
    fallback()
    updatePresentation()
  }
  const onVisibility = () => { lastPaint = 0; if (document.hidden) stop(); else start() }
  const onMotion = () => { reduced = motionQuery.matches; stop(); measure() }
  const loadFaces = (set: FontFaceSet) => {
    Promise.all([set.load('500 12px "JetBrains Mono"'), set.load('700 12px "JetBrains Mono"')]).then(measure, () => undefined)
  }
  const onFontsLoaded = () => {
    atlasKey = ''
    // The first loads were requested before the stylesheet arrived and found no face, so request them again.
    if (fonts && !facesKnown && knowsFaces()) {
      facesKnown = true
      loadFaces(fonts)
    }
  }
  const stopWatchingCover = onSketchbookCover(next => {
    covered = next
    if (covered) stop()
    else {
      paintedProgress = -1
      start()
    }
  })
  const resizeObserver = new ResizeObserver(measure)
  resizeObserver.observe(wrap)
  resizeObserver.observe(track)
  if (fonts) {
    fonts.addEventListener('loadingdone', onFontsLoaded)
    loadFaces(fonts)
  }
  window.addEventListener('scroll', onScroll, { passive: true })
  // A phone toolbar collapsing changes the viewport without resizing the
  // sheet, so re-evaluate whether it still spans the screen.
  window.addEventListener('resize', onScroll, { passive: true })
  window.addEventListener('pointermove', onPointer, { passive: true })
  window.addEventListener('pointerdown', onPress, { passive: true })
  document.addEventListener('pointerleave', onPointerLeave)
  window.addEventListener('pageshow', onScroll)
  document.addEventListener('visibilitychange', onVisibility)
  motionQuery.addEventListener('change', onMotion)
  canvas.addEventListener('webglcontextlost', onLost)
  measure()

  return () => {
    disposed = true
    stop()
    stopWatchingScroll()
    stopWatchingCover()
    resizeObserver.disconnect()
    fonts?.removeEventListener('loadingdone', onFontsLoaded)
    window.removeEventListener('scroll', onScroll)
    window.removeEventListener('resize', onScroll)
    window.removeEventListener('pointermove', onPointer)
    window.removeEventListener('pointerdown', onPress)
    document.removeEventListener('pointerleave', onPointerLeave)
    window.removeEventListener('pageshow', onScroll)
    document.removeEventListener('visibilitychange', onVisibility)
    motionQuery.removeEventListener('change', onMotion)
    canvas.removeEventListener('webglcontextlost', onLost)
    track.classList.remove('hero--ready', 'hero--fallback', 'hero--world')
    setHeroCovering(false)
    if (copy) copy.inert = false
    releaseGate(track)
    disposeGL()
  }
}

/** Shows the sketchbook button and clears its inline position and size, so the stylesheet places it again. */
function releaseGate(track: HTMLElement) {
  const gate = track.querySelector<HTMLButtonElement>('.hero__gate')
  if (!gate) return
  gate.hidden = false
  gate.removeAttribute('style')
}

/**
 * The hero's WebGL world. The scene stands still and scrolling flies the camera through it. All per-frame state
 * stays outside React.
 */
export default function AsciiWorld({ title }: AsciiWorldProps) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const wrap = wrapRef.current
    const canvas = canvasRef.current
    const track = wrap?.closest<HTMLElement>('.hero')
    if (!wrap || !canvas || !track) return
    const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, depth: false, stencil: false, premultipliedAlpha: true, powerPreference: 'low-power' })
    const fallback = () => {
      track.classList.remove('hero--ready', 'hero--world')
      track.classList.add('hero--fallback')
      releaseGate(track)
    }
    if (!gl) { fallback(); return }

    // Both programs link while the page goes on painting. The world starts once they are ready, so the first
    // render never waits on a shader compile.
    let linking: PendingPrograms
    try {
      linking = beginPrograms(gl, [[VERTEX, SCENE], [VERTEX, GLYPHS]])
    } catch (error) {
      console.warn('[hero] Falling back to static gateway', error)
      fallback()
      return
    }
    // From here the world draws the name. The DOM heading remains for screen readers and is hidden visually.
    track.classList.add('hero--world')
    // The terminal sheet is opaque before the world draws on it, so the page background stays unpainted while
    // the programs link. The first measure replaces this with the layout's real answer.
    setHeroCovering(true)

    let stopWorld: (() => void) | null = null
    let cancelled = false
    let poll = 0
    const wait = () => {
      poll = 0
      if (cancelled) return
      if (linking.settled()) stopWorld = startWorld({ gl, canvas, wrap, track, title, linking, fallback })
      else poll = requestAnimationFrame(wait)
    }
    wait()
    return () => {
      cancelled = true
      cancelAnimationFrame(poll)
      if (stopWorld) {
        stopWorld()
        return
      }
      linking.dispose()
      track.classList.remove('hero--ready', 'hero--fallback', 'hero--world')
      setHeroCovering(false)
    }
  }, [title])

  return (
    <div ref={wrapRef} className="hero__terminal" aria-hidden="true">
      <div className="hero__fallback" />
      <canvas ref={canvasRef} className="hero__plot" />
    </div>
  )
}
