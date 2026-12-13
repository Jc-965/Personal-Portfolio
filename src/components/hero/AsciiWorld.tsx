import { useEffect, useRef } from 'react'
import { createFollowGate, refreshInterval } from '../../utils/pacing'
import { beginPrograms, createTexture, uniformsOf, type PendingPrograms } from './gl'
import { buildGlyphAtlas } from './glyphAtlas'
import { NAME_SPREAD, NAME_TEXTURE, nameSlab } from './nameField'
import { buildNameField } from './nameTexture'
import { PRESS_PUSH, PULL_DEPTH, PULL_RADIUS, createPointerFx, easePull, pressAt } from './pointerFx'
import { GLYPHS, SCENE, VERTEX } from './shaders'
import { GLYPH_RAMP, gridFor, sceneProgress, arrivalProgress, smoothstep, type Grid } from './world'
import { setHeroCovering } from './heroCover'
import { pageScrollY } from '../../scroll/scrollSignal'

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
/** A pointer pan this close to its target has settled, and the scene paints at its ambient rate again. */
const LOOK_REST = 1e-4
/** The name is revealed from the left once the world has faded up. Seconds of scene time. */
const REVEAL_DELAY = 0.35
const REVEAL_DURATION = 1.4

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
 * Each frame is two passes: the scene at one texel per character cell into a texture, then glyphs onto the
 * canvas (see shaders.ts). Scroll position moves the camera and fades the hero out through custom properties on
 * the track.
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
  const sceneU = uniformsOf(gl, scene, ['uGrid', 'uTime', 'uProgress', 'uLook', 'uAspect', 'uNarrow', 'uName', 'uNamePos', 'uNameSize', 'uNameSpread', 'uNameReveal'] as const)
  const glyphU = uniformsOf(gl, glyphs, ['uScene', 'uAtlas', 'uGrid', 'uCell', 'uOffset', 'uGlyphs', 'uPointer', 'uPull', 'uPullRadius', 'uPullDepth', 'uPress', 'uPressPush'] as const)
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
  let sceneTime = 0
  let trackHeight = 1
  let viewportHeight = 1
  let trackTop = 0
  let scrollY = window.scrollY
  let progress = 0
  let visible = true
  let frameInterval = 1000 / 60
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
  const look = { x: 0, y: 0, targetX: 0, targetY: 0 }
  const fx = createPointerFx()
  // Dev builds expose the pointer state for inspection.
  if (import.meta.env.DEV) (window as Window & { __heroFx?: unknown }).__heroFx = fx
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

  const stop = () => { cancelAnimationFrame(raf); raf = 0 }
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
    // The camera covers 58% of its path while the hero is pinned and the rest while the next section arrives, so
    // it is still flying through the gate as the scene fades out.
    progress = travel * .58 + arrival * .42
    // Until the next section arrives, the fixed terminal is an opaque sheet over the whole viewport, and the page
    // background beneath it can stop painting. It does not cover on short or reduced-motion layouts, where CSS
    // pins it to the section, or while a collapsed phone toolbar leaves a strip of page below it. The visual
    // viewport keeps fractional heights under browser zoom, where innerHeight rounds. Reading it flushes pending
    // style and layout, so it is read before the writes below, and only when every other condition holds.
    const covers = trackHeight > 0 && fixedTerminal && !lost && !reduced && arrival === 0
      && viewportHeight + 0.01 >= (window.visualViewport?.height ?? window.innerHeight)
    setVar('--hero-scene-opacity', String(1 - smoothstep(arrival)))
    // The introduction stays in place and fades out over the first 30% of the travel.
    const copyOpacity = 1 - smoothstep(travel / .3)
    setVar('--hero-copy-opacity', String(copyOpacity))
    // The faded copy is inert, so it cannot be focused or selected. Setting inert to its current value still
    // rewrites the attribute and restyles the copy, so it is written only when it changes.
    const inert = copyOpacity < .05
    if (copy && copy.inert !== inert) copy.inert = inert
    visible = y < trackHeight && scrollY + viewportHeight > trackTop
    if (covers !== covering) {
      covering = covers
      setHeroCovering(covering)
    }
  }

  const draw = (now: number) => {
    raf = 0
    if (disposed || lost || !visible || document.hidden || !grid) return
    if (!reduced) raf = requestAnimationFrame(draw)
    // A frame that follows the scroll or the pointer paints at once, at the display's rate, so the flight never
    // trails the page. A frame that carries only the scene's own motion waits for the ambient interval.
    const steered = progress !== paintedProgress || Math.abs(look.targetX - look.x) > LOOK_REST || Math.abs(look.targetY - look.y) > LOOK_REST
    // A GPU that cannot hold a paint on every display frame drops to every second one (createFollowGate).
    const holds = keepsUp(now, now - lastFrame, paintedLast)
    lastFrame = now
    const gap = holds ? (steered ? 0 : frameInterval) : Math.max(frameInterval, refreshInterval() * 2)
    paintedLast = reduced || now - lastPaint >= gap - FRAME_SLACK
    if (!paintedLast) return
    paintedProgress = progress
    const dt = lastPaint ? Math.min(.1, (now - lastPaint) / 1000) : 0
    lastPaint = now
    if (!reduced) sceneTime += dt
    const ease = reduced ? 1 : 1 - Math.exp(-dt * 5)
    look.x += ((reduced ? 0 : look.targetX) - look.x) * ease
    look.y += ((reduced ? 0 : look.targetY) - look.y) * ease
    const reveal = reduced ? 1 : smoothstep((sceneTime - REVEAL_DELAY) / REVEAL_DURATION)

    // Pass 1: the scene, one texel per character cell.
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
    gl.viewport(0, 0, grid.cols, grid.rows)
    gl.useProgram(scene!)
    gl.uniform2f(sceneU.uGrid, grid.cols, grid.rows)
    gl.uniform1f(sceneU.uTime, reduced ? 0 : sceneTime)
    gl.uniform1f(sceneU.uProgress, progress)
    gl.uniform2f(sceneU.uLook, look.x, look.y)
    gl.uniform1f(sceneU.uAspect, (grid.cols * grid.cellW) / (grid.rows * grid.cellH))
    gl.uniform1f(sceneU.uNarrow, narrow ? 1 : 0)
    gl.activeTexture(gl.TEXTURE2)
    gl.bindTexture(gl.TEXTURE_2D, nameTexture!)
    gl.uniform1i(sceneU.uName, 2)
    if (slab) {
      gl.uniform3f(sceneU.uNamePos, slab.pos[0], slab.pos[1], slab.pos[2])
      gl.uniform2f(sceneU.uNameSize, slab.size[0], slab.size[1])
      gl.uniform1f(sceneU.uNameSpread, 2 * NAME_SPREAD * slab.size[0] / NAME_TEXTURE.width)
    }
    gl.uniform1f(sceneU.uNameReveal, slab ? reveal : -1)
    gl.drawArrays(gl.TRIANGLES, 0, 3)

    // Pass 2: glyphs onto the canvas, displaced by the pointer pull and the press.
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, canvas.width, canvas.height)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.useProgram(glyphs!)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, sceneTexture!)
    gl.uniform1i(glyphU.uScene, 0)
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, atlasTexture!)
    gl.uniform1i(glyphU.uAtlas, 1)
    gl.uniform2f(glyphU.uGrid, grid.cols, grid.rows)
    gl.uniform2f(glyphU.uCell, grid.cellW * dpr, grid.cellH * dpr)
    gl.uniform2f(glyphU.uOffset, grid.offsetX * dpr, grid.offsetY * dpr)
    gl.uniform1f(glyphU.uGlyphs, GLYPH_RAMP.length)
    easePull(fx, dt)
    const press = reduced ? { x: 0, y: 0, radius: 0, strength: 0 } : pressAt(fx, now / 1000)
    gl.uniform2f(glyphU.uPointer, fx.px * dpr, fx.py * dpr)
    gl.uniform1f(glyphU.uPull, fx.pull)
    gl.uniform1f(glyphU.uPullRadius, PULL_RADIUS * dpr)
    gl.uniform1f(glyphU.uPullDepth, PULL_DEPTH * dpr)
    gl.uniform4f(glyphU.uPress, press.x * dpr, press.y * dpr, press.radius * dpr, press.strength)
    gl.uniform1f(glyphU.uPressPush, PRESS_PUSH * dpr)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    // Adding a class the track already has still rewrites the attribute, so the first painted frame adds it once.
    if (!ready) {
      ready = true
      track.classList.add('hero--ready')
    }
  }
  const start = () => {
    if (!raf && visible && !document.hidden && !lost && !disposed) raf = requestAnimationFrame(draw)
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
    // The atlas is a function of the cell, its scale, and the faces the ramp is drawn in. A face that loads later
    // can change the glyphs without changing the cell, so the key holds each family's loaded state, and
    // onFontsLoaded clears it for every other face. Without the font set the atlas is rebuilt every time.
    const atlasScale = Math.ceil(dpr * 2)
    const faces = fonts ? `${fonts.check('500 12px "JetBrains Mono"', GLYPH_RAMP)}:${fonts.check('500 12px "IBM Plex Mono"', GLYPH_RAMP)}` : ''
    const key = `${cellW}:${cell.height}:${cell.fontPx}:${atlasScale}:${faces}`
    if (fonts && key === atlasKey) return
    const atlas = buildGlyphAtlas(cellW, cell.height, cell.fontPx, atlasScale)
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
    viewportHeight = height
    fixedTerminal = getComputedStyle(wrap).position === 'fixed'
    narrow = width < 768
    const cell = narrow ? CELL.narrow : CELL.wide
    trackHeight = track.offsetHeight
    trackTop = track.getBoundingClientRect().top + window.scrollY
    frameInterval = 1000 / (narrow ? 30 : 60)
    // The narrow layout renders its small glyphs at up to 3x. The wide layout caps at 2x.
    dpr = Math.min(narrow ? 3 : 2, window.devicePixelRatio || 1)
    canvas.width = Math.round(width * dpr)
    canvas.height = Math.round(height * dpr)
    const ctx = document.createElement('canvas').getContext('2d')
    if (ctx) ctx.font = `500 ${cell.fontPx}px ${FONT_FAMILY}`
    const cellW = ctx?.measureText('M').width || cell.fontPx * .6
    grid = gridFor(width, height, cellW, cell.height)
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
      gap: 2 * NAME_GAP / height,
      ink: nameInk,
    })
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, sceneTexture!)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, grid.cols, grid.rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    uploadAtlas(cellW, cell)
    scrollY = window.scrollY
    updatePresentation()
    lastPaint = 0
    start()
  }
  const onScroll = () => {
    scrollY = pageScrollY()
    updatePresentation()
    if (visible) start()
    else stop()
  }
  const onPointer = (event: PointerEvent) => {
    fx.x = event.clientX
    fx.y = viewportHeight - event.clientY
    fx.targetPull = finePointer.matches && visible ? 1 : 0
    if (reduced || !finePointer.matches || !visible) return
    look.targetX = (event.clientX / window.innerWidth - .5) * .065
    look.targetY = -(event.clientY / window.innerHeight - .5) * .045
  }
  const onPointerLeave = () => { fx.targetPull = 0 }
  const onPress = (event: PointerEvent) => {
    if (!visible) return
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
    disposeGL()
  }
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
    const fallback = () => { track.classList.remove('hero--ready', 'hero--world'); track.classList.add('hero--fallback') }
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
