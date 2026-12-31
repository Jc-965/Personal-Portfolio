import { useEffect, useRef } from 'react'
import { beginPrograms, createTexture, uniformsOf } from '../hero/gl'
import { buildGlyphAtlas } from '../hero/glyphAtlas'
import { NAME_SPREAD, NAME_TEXTURE, nameSlab } from '../hero/nameField'
import { buildNameField } from '../hero/nameTexture'
import { PRESS_PUSH, PULL_DEPTH, PULL_RADIUS, createPointerFx, easeLook, easePull, frameStep, pressAt, pullMoving } from '../hero/pointerFx'
import { GLYPHS, SCENE, VERTEX } from '../hero/shaders'
import { CELL, FONT_FAMILY, GLYPH_RAMP, gateway, gridFor, inkScale, type Grid } from '../hero/world'
import { setCovering } from '../hero/heroCover'
import { onScroll as onScrollFrame } from '../../scroll/scrollSignal'
import { NARROW_CEILING, endingNameEye, endingProgress, endingView } from './view'

/** Clearance between the lettering and the copy under it, in CSS pixels. */
const NAME_GAP = 40
/** How long a press takes to settle, in seconds. */
const PRESS_SECONDS = 0.9

interface EndingWorldProps {
  /** Lines of the lettering separated by newlines. */
  title: string
}

/**
 * Runs the ending's world on `canvas`, which fills `section`. It draws the hero's scene with the hero's shaders and
 * paints only when the scroll, the pointer, or the size changes. Returns its teardown, or null without WebGL2.
 */
function startEnding(section: HTMLElement, canvas: HTMLCanvasElement, title: string): (() => void) | null {
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' })
  if (!gl) return null
  const linking = beginPrograms(gl, [[VERTEX, SCENE], [VERTEX, GLYPHS]])
  const copy = section.querySelector<HTMLElement>('.ending__copy')
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
  const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)')
  const lines = title.split('\n')
  const fx = createPointerFx()

  let programs: { scene: WebGLProgram; glyphs: WebGLProgram } | null = null
  let locate: ReturnType<typeof locations> | null = null
  let textures: { scene: WebGLTexture; atlas: WebGLTexture; name: WebGLTexture } | null = null
  let framebuffer: WebGLFramebuffer | null = null
  let grid: Grid | null = null
  let slab: ReturnType<typeof nameSlab> | null = null
  let narrow = false
  let dpr = 1
  let width = 1
  let height = 1
  let top = 0
  let viewportHeight = 1
  let scrollY = window.scrollY
  let raf = 0
  let lastPaint = 0
  let lost = false
  let disposed = false

  const locations = () => ({
    scene: uniformsOf(gl, programs!.scene, ['uGrid', 'uGate', 'uPine', 'uCamera', 'uLook', 'uProgress', 'uAspect', 'uName', 'uNamePos', 'uNameEye', 'uNameSize', 'uNameSpread', 'uNameHalo', 'uNameOpacity'] as const),
    glyphs: uniformsOf(gl, programs!.glyphs, ['uScene', 'uAtlas', 'uGrid', 'uCell', 'uOffset', 'uGlyphs', 'uAtlasCells', 'uPineGlow', 'uPointer', 'uPull', 'uPullRadius', 'uPullDepth', 'uPress', 'uPressPush'] as const),
  })
  const visible = () => scrollY + viewportHeight > top && scrollY < top + height

  const draw = (now: number) => {
    raf = 0
    if (disposed || lost || !programs || !locate || !grid || !visible()) {
      lastPaint = 0
      return
    }
    const dt = frameStep(lastPaint, now)
    lastPaint = now
    const still = motion.matches
    const aspect = width / height
    const looking = !still && easeLook(fx, dt, width, height)
    const view = endingView(still ? 1 : endingProgress(scrollY, top, height, viewportHeight), aspect, narrow)
    const { scene, glyphs } = locate

    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
    gl.viewport(0, 0, grid.cols, grid.rows)
    gl.useProgram(programs.scene)
    gl.uniform4f(scene.uCamera, view.camera.x, view.camera.y, view.camera.z, view.camera.tilt)
    gl.uniform2f(scene.uLook, view.look[0] + fx.lookX, view.look[1] + fx.lookY)
    gl.uniform1f(scene.uProgress, view.light)
    gl.uniform1f(scene.uNameOpacity, slab ? 1 : 0)
    if (slab) gl.uniform3f(scene.uNameEye, ...endingNameEye(slab.pos[2], view.look))
    gl.drawArrays(gl.TRIANGLES, 0, 3)

    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, canvas.width, canvas.height)
    gl.useProgram(programs.glyphs)
    if (!still) easePull(fx, dt)
    const press = pressAt(fx, now / 1000)
    gl.uniform2f(glyphs.uPointer, fx.px * dpr, fx.py * dpr)
    gl.uniform1f(glyphs.uPull, still ? 0 : fx.pull)
    gl.uniform4f(glyphs.uPress, press.x * dpr, press.y * dpr, press.radius * dpr, press.strength)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    if (fx.press && now / 1000 - fx.press.startedAt > PRESS_SECONDS) fx.press = null

    if (!still && (looking || pullMoving(fx) || fx.press)) raf = requestAnimationFrame(draw)
    else lastPaint = 0
  }
  const paint = () => {
    if (!raf && !lost && visible()) raf = requestAnimationFrame(draw)
  }

  // The section is opaque, so the page background can stop painting while it fills the viewport.
  const cover = () => setCovering('ending', !lost && height > 1 && scrollY >= top - 0.5)

  const measure = () => {
    if (disposed || lost || !programs || !locate || !textures) return
    const rect = section.getBoundingClientRect()
    scrollY = window.scrollY
    viewportHeight = window.innerHeight
    top = rect.top + scrollY
    if (!rect.width || !rect.height) {
      // A journey page hides the footer.
      height = 1
      cover()
      return
    }
    width = rect.width
    height = rect.height
    narrow = width / height < 0.82
    const cell = width < 768 || height < 520 ? CELL.narrow : CELL.wide
    dpr = inkScale(width, height, window.devicePixelRatio || 1)
    canvas.width = Math.round(width * dpr)
    canvas.height = Math.round(height * dpr)
    const text = document.createElement('canvas').getContext('2d')
    if (text) text.font = `500 ${cell.fontPx}px ${FONT_FAMILY}`
    const cellW = text?.measureText('M').width || cell.fontPx * 0.6
    grid = gridFor(width, height, cellW, cell.height)
    const aspect = width / height
    const gate = gateway(aspect, narrow)

    const field = buildNameField(lines, FONT_FAMILY)
    if (field) {
      gl.activeTexture(gl.TEXTURE2)
      gl.bindTexture(gl.TEXTURE_2D, textures.name)
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, field.width, field.height, 0, gl.RED, gl.UNSIGNED_BYTE, field.bytes)
    }
    // The lettering stands on the copy's left edge, just above its first line.
    slab = field && copy ? nameSlab({
      narrow,
      aspect,
      left: ((copy.offsetLeft / width) * 2 - 1) * aspect,
      top: 1 - (2 * copy.offsetTop) / height,
      gap: (2 * Math.min(NAME_GAP, 0.06 * height)) / height,
      ceiling: NARROW_CEILING,
      ink: field.ink,
    }) : null

    gl.useProgram(programs.scene)
    gl.uniform4f(locate.scene.uGate, gate.x, gate.y, gate.z, gate.scale)
    // Behind the camera, where the shader leaves the pine out.
    gl.uniform2f(locate.scene.uPine, 0, -100)
    gl.uniform2f(locate.scene.uGrid, grid.cols, grid.rows)
    gl.uniform1f(locate.scene.uAspect, (grid.cols * grid.cellW) / (grid.rows * grid.cellH))
    gl.uniform1i(locate.scene.uName, 2)
    if (slab) {
      gl.uniform3f(locate.scene.uNamePos, ...slab.pos)
      gl.uniform2f(locate.scene.uNameSize, ...slab.size)
      // The hills behind the lettering are as bright as its second line.
      gl.uniform1f(locate.scene.uNameHalo, 0.9)
      gl.uniform1f(locate.scene.uNameSpread, (2 * NAME_SPREAD * slab.size[0]) / NAME_TEXTURE.width)
    }
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, textures.scene)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, grid.cols, grid.rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    const atlas = buildGlyphAtlas(cellW, cell.height, cell.fontPx, Math.ceil(dpr * 2))
    if (atlas) {
      gl.activeTexture(gl.TEXTURE1)
      gl.bindTexture(gl.TEXTURE_2D, textures.atlas)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas)
    }
    gl.useProgram(programs.glyphs)
    gl.uniform1i(locate.glyphs.uScene, 0)
    gl.uniform1i(locate.glyphs.uAtlas, 1)
    gl.uniform2f(locate.glyphs.uGrid, grid.cols, grid.rows)
    gl.uniform2f(locate.glyphs.uCell, grid.cellW * dpr, grid.cellH * dpr)
    gl.uniform2f(locate.glyphs.uOffset, grid.offsetX * dpr, grid.offsetY * dpr)
    gl.uniform1f(locate.glyphs.uGlyphs, GLYPH_RAMP.length)
    gl.uniform1f(locate.glyphs.uAtlasCells, GLYPH_RAMP.length)
    gl.uniform1f(locate.glyphs.uPineGlow, 0)
    gl.uniform1f(locate.glyphs.uPullRadius, PULL_RADIUS * dpr)
    gl.uniform1f(locate.glyphs.uPullDepth, PULL_DEPTH * dpr)
    gl.uniform1f(locate.glyphs.uPressPush, PRESS_PUSH * dpr)
    cover()
    // A resized canvas is blank until it is drawn, so draw in this task instead of the next frame.
    cancelAnimationFrame(raf)
    draw(performance.now())
  }

  // Content above the ending can grow without resizing it, which moves its top.
  const place = () => {
    const next = section.getBoundingClientRect().top + window.scrollY
    if (Math.abs(next - top) < 0.5) return
    top = next
    cover()
    paint()
  }
  const stopScroll = onScrollFrame((_progress, _velocity, _time, position) => {
    if (position === scrollY) return
    scrollY = position
    cover()
    paint()
  })
  const toCanvas = (event: PointerEvent) => ({ x: event.clientX, y: height - (event.clientY + scrollY - top) })
  const onMove = (event: PointerEvent) => {
    if (motion.matches || !finePointer.matches || event.pointerType === 'touch' || !visible()) return
    Object.assign(fx, toCanvas(event))
    fx.targetPull = 1
    paint()
  }
  const onLeave = () => {
    fx.targetPull = 0
    paint()
  }
  const onPress = (event: PointerEvent) => {
    if (motion.matches || event.pointerType === 'touch' || event.button !== 0) return
    if (event.target instanceof Element && event.target.closest('a,button,input,textarea')) return
    fx.press = { ...toCanvas(event), startedAt: performance.now() / 1000 }
    paint()
  }
  const onLost = (event: Event) => {
    event.preventDefault()
    lost = true
    section.classList.remove('ending--world')
    cover()
  }
  const sizes = new ResizeObserver(measure)
  const page = new ResizeObserver(place)

  let poll = 0
  const begin = () => {
    poll = 0
    if (!linking.settled()) {
      poll = requestAnimationFrame(begin)
      return
    }
    try {
      const [scene, glyphs] = linking.finish()
      programs = { scene, glyphs }
      locate = locations()
      textures = { scene: createTexture(gl, gl.NEAREST), atlas: createTexture(gl, gl.LINEAR), name: createTexture(gl, gl.LINEAR) }
      framebuffer = gl.createFramebuffer()
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, textures.scene, 0)
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    } catch (error) {
      console.warn('[ending] the footer falls back to plain text', error)
      return
    }
    // The heading leaves the layout before the first measure, which places the lettering over the copy.
    section.classList.add('ending--world')
    sizes.observe(section)
    page.observe(document.body)
  }
  begin()
  window.addEventListener('pointermove', onMove, { passive: true })
  document.addEventListener('pointerleave', onLeave)
  section.addEventListener('pointerdown', onPress)
  canvas.addEventListener('webglcontextlost', onLost)
  motion.addEventListener('change', paint)

  return () => {
    disposed = true
    cancelAnimationFrame(raf)
    cancelAnimationFrame(poll)
    stopScroll()
    sizes.disconnect()
    page.disconnect()
    window.removeEventListener('pointermove', onMove)
    document.removeEventListener('pointerleave', onLeave)
    section.removeEventListener('pointerdown', onPress)
    canvas.removeEventListener('webglcontextlost', onLost)
    motion.removeEventListener('change', paint)
    section.classList.remove('ending--world')
    setCovering('ending', false)
    linking.dispose()
    if (programs) {
      gl.deleteProgram(programs.scene)
      gl.deleteProgram(programs.glyphs)
    }
    if (textures) for (const texture of Object.values(textures)) gl.deleteTexture(texture)
    gl.deleteFramebuffer(framebuffer)
  }
}

/** The hero's ASCII world behind the footer, at sunrise. Without WebGL2 the footer keeps its plain heading. */
export default function EndingWorld({ title }: EndingWorldProps) {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current
    const section = canvas?.closest<HTMLElement>('.ending')
    if (!canvas || !section) return
    return startEnding(section, canvas, title) ?? undefined
  }, [title])

  return <canvas ref={ref} className="ending__plot" aria-hidden="true" />
}
