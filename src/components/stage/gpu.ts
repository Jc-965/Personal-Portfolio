/**
 * WebGL helpers shared by the stage renderers (TeardownCanvas, ChapterCanvas, and RolesStage): the ImageBitmap
 * decode probe, program link checks and pipeline priming, the studio environment map that every stage shares, and
 * the product render target the composite reads.
 */
import * as THREE from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { refreshInterval } from '../../utils/pacing'

/**
 * Decode options that make an ImageBitmap upload the same bytes as an image element under three's defaults for an
 * sRGB texture: flipY, no premultiplication, and the browser's colour conversion.
 */
export const BITMAP_OPTIONS: ImageBitmapOptions = { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'default' }
// Rooms only supply the average colour under each ASCII cell. Start at the first mip level
// of the 2400 × 1350 photos and let roomLod use the actual uploaded size.
export const ROOM_BITMAP_OPTIONS: ImageBitmapOptions = { ...BITMAP_OPTIONS, resizeWidth: 1200, resizeQuality: 'high' }
let flipProbe: Promise<boolean> | null = null

/**
 * Resolves true where createImageBitmap honours BITMAP_OPTIONS' flip. A browser that ignored imageOrientation
 * would draw every screen and room upside down, so where the probe fails a stage decodes through image elements.
 */
export function bitmapsFlip(): Promise<boolean> {
  flipProbe ??= (async () => {
    try {
      const source = new OffscreenCanvas(1, 2)
      const paint = source.getContext('2d')
      const read = new OffscreenCanvas(1, 2).getContext('2d')
      if (!paint || !read) return false
      paint.fillStyle = '#f00'
      paint.fillRect(0, 0, 1, 1)
      paint.fillStyle = '#00f'
      paint.fillRect(0, 1, 1, 1)
      const bitmap = await createImageBitmap(source, BITMAP_OPTIONS)
      read.drawImage(bitmap, 0, 0)
      bitmap.close()
      return read.getImageData(0, 0, 1, 1).data[2] > 128
    } catch {
      return false
    }
  })()
  return flipProbe
}

/**
 * Viewport heights above and below the viewport within which a stage keeps its product target allocated. The
 * target is about 63 bytes per device pixel, so a stage beyond the band frees it and allocates it again on return.
 */
export const TARGET_BAND = 0.5

/**
 * Records a User Timing measure from `start` (a performance.now() value) to now, which the Performance panel
 * lists under Timings. A browser without the options form of performance.measure records nothing.
 */
export function timed(name: string, start: number) {
  try {
    performance.measure(name, { start, end: performance.now() })
  } catch {
    // The measure is diagnostic only.
  }
}

/** True once a program's parallel link has finished. three's WebGLProgram.isReady is missing from its typings. */
export const linked = (program: unknown) => (program as { isReady?: () => boolean }).isReady?.() ?? true

/** Animation frames a stage waits for parallel program links before it goes on regardless, about 2 s at 60 Hz. */
export const LINK_POLLS = 120

/**
 * Returns a poll that turns true once every program submitted to `renderer` before this call can be used without a
 * wait. Create it right after the last compile() of a batch. With KHR_parallel_shader_compile the poll reads each
 * program's completion status. Firefox on macOS lacks the extension, and there a program's first use waits for
 * every link queued ahead of it (about 220 ms for 24 materials), so the poll reads a fence placed after the links
 * in the command stream instead, which answers without a wait. The fence is used only without the extension,
 * because fenceSync itself waits for the queue in WebKit.
 */
export function linkGate(renderer: THREE.WebGLRenderer): () => boolean {
  const gl = renderer.getContext() as WebGL2RenderingContext
  if (renderer.extensions.has('KHR_parallel_shader_compile') || typeof gl.fenceSync !== 'function') {
    return () => (renderer.info.programs ?? []).every(linked)
  }
  let fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
  // A fence is not submitted until a flush, and would never signal.
  gl.flush()
  return () => {
    if (!fence) return true
    if (gl.clientWaitSync(fence, 0, 0) === gl.TIMEOUT_EXPIRED) return false
    gl.deleteSync(fence)
    fence = null
    return true
  }
}

/**
 * Resolves once linkGate reports the programs submitted so far ready, polled once per animation frame, or after
 * LINK_POLLS frames. Where the extension exists and the links are complete it resolves without waiting a frame.
 */
export function untilLinked(renderer: THREE.WebGLRenderer): Promise<void> {
  const ready = linkGate(renderer)
  return new Promise((resolve) => {
    let polls = 0
    const poll = () => {
      if (ready() || ++polls >= LINK_POLLS) resolve()
      else requestAnimationFrame(poll)
    }
    poll()
  })
}

/**
 * The layer primePipelines draws on. No scene uses it. worldkit/studio.ts recognises a priming draw by this layer
 * (PRIME_MASK there), so the two must match.
 */
const PRIME_LAYER = 31
/** The most objects primePipelines draws in one frame. */
const PRIME_BATCH = 8
/** A frame gap longer than this many display intervals counts as late and drops the batch back to one object. */
const PRIME_LATE = 1.6
/** Milliseconds after which primePipelines stops, so a slow renderer delays a scene by no more than this. */
export const PRIME_BUDGET = 700
/** Milliseconds of draws after which a frame's batch ends early, so one frame holds at most one slow first draw. */
const PRIME_SLICE = 4

/**
 * Draws one visible object for each distinct material of `scene` into `target` over several animation frames, and
 * resolves after the last. A driver builds a program's pipeline state at its first draw. With a cold shader cache
 * (a first visit) that takes about 30 ms per material, and Safari and Firefox block the page for it when the
 * canvas presents (95 to 285 ms for a role world drawn whole in Safari). Drawing offscreen, a few objects per
 * frame, keeps that work off any one visible frame.
 *
 * The batch starts at one object, doubles after a frame that arrived on time, and drops back to one after a late
 * frame, so a warm cache finishes in a few frames. A batch also ends once its draws have taken PRIME_SLICE ms,
 * because a first draw that waits on a link can take 100 ms. The run stops after `budget` ms, and the objects it
 * did not reach draw cold. A software renderer never keeps up with the display's rate, so without the budget it
 * would draw one object per frame to the end. A scene prepared ahead of need can pass a longer budget.
 *
 * `target` must have the format and sample count of the target the scene draws into, because the pipeline state
 * depends on both. Hidden objects are skipped and draw cold on their first show. After the run the scene's shadow
 * maps hold only the last object drawn, so the caller must redraw them. The run ends early when `alive` returns
 * false or a draw throws, since priming changes no result.
 */
export function primePipelines(renderer: THREE.WebGLRenderer, scene: THREE.Object3D, camera: THREE.Camera, target: THREE.WebGLRenderTarget, alive: () => boolean, budget = PRIME_BUDGET): Promise<void> {
  const shown = (object: THREE.Object3D) => {
    for (let at: THREE.Object3D | null = object; at; at = at.parent) if (!at.visible) return false
    return true
  }
  const lights: THREE.Object3D[] = []
  const queue: THREE.Object3D[] = []
  const seen = new Set<string>()
  scene.traverse((object) => {
    if (!shown(object)) return
    if ((object as THREE.Light).isLight) {
      lights.push(object)
      return
    }
    const drawable = object as THREE.Mesh
    if (!drawable.isMesh && !(object as THREE.Points).isPoints && !(object as THREE.Line).isLine && !(object as THREE.Sprite).isSprite) return
    // The object type sets the topology and the instancing, and a shadow caster also draws with a depth material.
    let fresh = false
    for (const material of Array.isArray(drawable.material) ? drawable.material : [drawable.material]) {
      const key = `${material.uuid}:${object.type}:${object.castShadow}`
      if (!seen.has(key)) fresh = true
      seen.add(key)
    }
    if (fresh) queue.push(object)
  })

  /** Draws `object` alone, lit by every light, on a layer no other object is on. */
  const drawOne = (object: THREE.Object3D) => {
    const culled = object.frustumCulled
    const mask = camera.layers.mask
    const bound = renderer.getRenderTarget()
    object.frustumCulled = false
    object.layers.enable(PRIME_LAYER)
    for (const light of lights) light.layers.enable(PRIME_LAYER)
    camera.layers.set(PRIME_LAYER)
    // Every draw renders the shadow maps, with this object as the only caster. A lit program samples them, and a
    // light whose map was never drawn has no depth texture to bind to its shadow sampler.
    if (renderer.shadowMap.enabled) renderer.shadowMap.needsUpdate = true
    try {
      renderer.setRenderTarget(target)
      renderer.render(scene, camera)
    } finally {
      renderer.setRenderTarget(bound)
      camera.layers.mask = mask
      for (const light of lights) light.layers.disable(PRIME_LAYER)
      object.layers.disable(PRIME_LAYER)
      object.frustumCulled = culled
    }
  }

  return new Promise((resolve) => {
    let batch = 1
    let first = 0
    let last = 0
    const step = (now: number) => {
      first ||= now
      if (!queue.length || !alive() || now - first > budget) { resolve(); return }
      if (last) batch = now - last > refreshInterval() * PRIME_LATE ? 1 : Math.min(PRIME_BATCH, batch * 2)
      last = now
      try {
        const began = performance.now()
        for (let drawn = 0; drawn < batch && queue.length; drawn++) {
          drawOne(queue.shift()!)
          if (performance.now() - began > PRIME_SLICE) break
        }
      } catch {
        resolve()
        return
      }
      requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
  })
}

/** A project stage's scene and composite, and the targets its programs are compiled and primed against. */
export interface StageWarmup {
  scene: THREE.Object3D
  camera: THREE.Camera
  /** The product target the scene renders into, and its unsized twin, which primePipelines draws into. */
  target: THREE.WebGLRenderTarget
  primeTarget: THREE.WebGLRenderTarget
  composite: { scene: THREE.Object3D; camera: THREE.Camera }
  /** False once the stage is disposed or has failed, which ends the warm-up. */
  alive(): boolean
  /** Runs once, when every program is linked, warmed, and primed. */
  done(): void
}

/**
 * Warms a project stage's programs over several frames before it shows, so its first frames build no programs or
 * pipeline state, and then calls `done`. Returns the call that cancels the warm-up.
 *
 * 1. On the frame after the scene is built, compile() submits a program for every mesh in the scene, visible or not,
 *    so the programs of parts that show later exist before they show. The scene compiles against the product target
 *    it renders into, since compiling against the canvas's output configuration builds a second set of programs on
 *    the first draw. Where KHR_parallel_shader_compile exists the driver links them in the background.
 *    compileAsync is avoided because its polling cannot be cancelled and reads deleted programs after an unmount.
 * 2. The links are polled once a frame (linkGate) until every one reports complete, so the first draw never blocks
 *    on a link. After LINK_POLLS frames the warm-up moves on, and a link still pending blocks that one draw.
 * 3. A program's first use reads its info logs and its uniform table, about 100 ms across the teardown's programs,
 *    so each program goes through that first use (getUniforms) one per frame.
 * 4. primePipelines draws each material once offscreen, so the first scene pass builds no pipeline state.
 */
export function warmStage(renderer: THREE.WebGLRenderer, warmup: StageWarmup): () => void {
  const { scene, camera, target, primeTarget, composite, alive, done } = warmup
  let frame = 0
  let polls = 0
  let linksReady = () => true
  let primed = false
  const warmed = new Set<unknown>()
  const awaitLinks = () => {
    frame = 0
    if (!alive()) return
    const programs = renderer.info.programs ?? []
    if (++polls < LINK_POLLS && !linksReady()) {
      frame = requestAnimationFrame(awaitLinks)
      return
    }
    const cold = programs.find((program) => !warmed.has(program))
    if (cold) {
      warmed.add(cold)
      cold.getUniforms()
      frame = requestAnimationFrame(awaitLinks)
      return
    }
    if (!primed) {
      primed = true
      primePipelines(renderer, scene, camera, primeTarget, alive).then(() => {
        if (alive()) frame = requestAnimationFrame(awaitLinks)
      })
      return
    }
    done()
  }
  // The programs are submitted on the frame after the scene is built, so the two never share one task.
  frame = requestAnimationFrame(() => {
    frame = 0
    if (!alive()) return
    renderer.setRenderTarget(target)
    renderer.compile(scene, camera)
    renderer.setRenderTarget(null)
    renderer.compile(composite.scene, composite.camera)
    linksReady = linkGate(renderer)
    frame = requestAnimationFrame(awaitLinks)
  })
  return () => cancelAnimationFrame(frame)
}

/** Texture uploads waiting to run. */
export interface UploadQueue {
  /** Queues an upload, ahead of the others when `urgent`. */
  add(job: () => void, urgent: boolean): void
  /** Starts the uploads once the stage's programs are ready. */
  start(): void
  clear(): void
}

/**
 * Texture uploads, urgent ones first. They start once every program has linked (`ready`) and then run one per
 * animation frame, so no frame carries two uploads and none queues behind the shader links in the GPU process. A
 * screen's upload blocks the main thread for about 20 to 25 ms. An upload waits while `held` is true. Nothing is
 * queued once `open` turns false, when the stage is disposed or has failed.
 */
export function createUploadQueue(open: () => boolean, ready: () => boolean, held: () => boolean): UploadQueue {
  const jobs: (() => void)[] = []
  let frame = 0
  const pump = () => {
    frame = 0
    if (!open() || !ready()) return
    if (!held()) jobs.shift()?.()
    if (jobs.length) frame = requestAnimationFrame(pump)
  }
  return {
    add(job, urgent) {
      if (!open()) return
      if (urgent) jobs.unshift(job)
      else jobs.push(job)
      if (ready() && !frame) frame = requestAnimationFrame(pump)
    },
    start() {
      if (jobs.length && !frame) frame = requestAnimationFrame(pump)
    },
    clear() {
      jobs.length = 0
      cancelAnimationFrame(frame)
    },
  }
}

/**
 * Waits for every pending program link. Chrome tracks each parallel link with a completion query, and a program
 * deleted while that query is still pending logs "GL_INVALID_VALUE: glGetProgramiv: Program object expected" once
 * per poll. Reading LINK_STATUS makes the client wait for the query first, so this must run before any material
 * of the renderer is disposed.
 */
export function settleLinks(renderer: THREE.WebGLRenderer) {
  const gl = renderer.getContext()
  for (const entry of renderer.info.programs ?? []) {
    if (entry.program) gl.getProgramParameter(entry.program as WebGLProgram, gl.LINK_STATUS)
  }
}

/** A stage's environment map and the call that frees it. */
export interface Environment {
  texture: THREE.Texture
  dispose(): void
}

/** The blur applied to the studio room, the same for every stage. */
const ENVIRONMENT_SIGMA = 0.04

/**
 * The studio environment's prefiltered map as half-float RGBA texels, rows from the bottom, once warmEnvironment
 * has built it. Every stage draws the same room, so one build serves every WebGL context on the page.
 */
let sharedTexels: { data: Uint16Array; width: number; height: number } | null = null
let warming: Promise<void> | null = null

/** Resolves at the next animation frame, or in a task while the page is hidden and produces no frames. */
const nextFrame = () => new Promise<void>((resolve) => {
  if (document.hidden) window.setTimeout(resolve, 0)
  else requestAnimationFrame(() => resolve())
})

/** Animation frames untilDrawn waits before it resolves regardless. */
const DRAW_POLLS = 120

/**
 * Resolves once the GPU has run every command submitted so far, polled once per animation frame, or after
 * DRAW_POLLS frames. A synchronous read from the context (a pixel read or a status query) would block the main
 * thread on the same commands, which takes about 100 ms after draws with programs the driver has not used before.
 */
function untilDrawn(renderer: THREE.WebGLRenderer): Promise<void> {
  const gl = renderer.getContext() as WebGL2RenderingContext
  if (typeof gl.fenceSync !== 'function') return Promise.resolve()
  const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
  if (!fence) return Promise.resolve()
  // A fence is not submitted until a flush, and would never signal.
  gl.flush()
  return new Promise((resolve) => {
    let polls = 0
    const poll = () => {
      if (++polls >= DRAW_POLLS || gl.isContextLost() || gl.clientWaitSync(fence, 0, 0) !== gl.TIMEOUT_EXPIRED) {
        gl.deleteSync(fence)
        resolve()
      } else if (document.hidden) window.setTimeout(poll, 16)
      else requestAnimationFrame(poll)
    }
    poll()
  })
}

/** The cube size PMREMGenerator.fromScene uses when its caller passes none. */
const PMREM_SIZE = 256

/**
 * Meshes that carry the materials PMREMGenerator draws with besides the scene's own: the blur, the GGX filter, and
 * the background box. The generator creates them inside fromScene and draws with each at once, which waits for
 * its link. They are private members of the generator, created here by the calls fromScene makes, so they can link
 * with the room's programs before the build. Returns null where this three.js version keeps them elsewhere, and the
 * build then waits on them.
 */
function generatorWarmups(pmrem: THREE.PMREMGenerator): THREE.Object3D | null {
  const internals = pmrem as unknown as {
    _setSize?: (size: number) => void
    _allocateTargets?: () => THREE.WebGLRenderTarget
    _blurMaterial?: THREE.Material | null
    _ggxMaterial?: THREE.Material | null
    _backgroundBox?: THREE.Mesh | null
  }
  try {
    if (typeof internals._setSize !== 'function' || typeof internals._allocateTargets !== 'function' || internals._backgroundBox !== null) return null
    internals._setSize(PMREM_SIZE)
    // The call creates both filter materials and returns a target, which fromScene allocates again for itself.
    internals._allocateTargets().dispose()
    const background = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial({ name: 'PMREM.Background', side: THREE.BackSide, depthWrite: false, depthTest: false }))
    internals._backgroundBox = background
    // A program's key records whether its geometry has positions and normals. The generator draws both filters
    // on planes with positions and no normals, and the background on this box.
    const group = new THREE.Group()
    const plane = new THREE.BufferGeometry()
    plane.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3))
    for (const material of [internals._blurMaterial, internals._ggxMaterial]) {
      if (material) group.add(new THREE.Mesh(plane, material))
    }
    group.add(new THREE.Mesh(background.geometry, background.material))
    return group
  } catch {
    return null
  }
}

/**
 * Builds the studio environment once, in a context of its own, and keeps its texels for createEnvironment. Every
 * program the build draws with links in parallel first and has its first use in a frame of its own, so the build
 * never waits on a shader compile, which takes about 300 ms on the main thread when a stage builds the map itself.
 * The context, the links, and the build each run in their own task. The promise resolves when the texels are ready
 * or the build has failed, and never rejects. After a failure each stage builds its own map, as createEnvironment
 * does without this call.
 */
export function warmEnvironment(): Promise<void> {
  warming ??= (async () => {
    const start = performance.now()
    let renderer: THREE.WebGLRenderer | null = null
    try {
      renderer = new THREE.WebGLRenderer({ canvas: document.createElement('canvas'), antialias: false, alpha: true, depth: false, stencil: false, powerPreference: 'high-performance' })
      // Match the stage renderers' settings, so the build is the same one a stage would make.
      renderer.outputColorSpace = THREE.LinearSRGBColorSpace
      renderer.toneMapping = THREE.NoToneMapping
      renderer.setClearColor(0x000000, 0)
      timed('environment:context', start)
      // Creating a context waits on the GPU process, so the links start in the next frame.
      await nextFrame()
      const linkStart = performance.now()
      const pmrem = new THREE.PMREMGenerator(renderer)
      const room = new RoomEnvironment()
      const warmups = generatorWarmups(pmrem)
      const camera = new THREE.PerspectiveCamera(90, 1, 0.1, 100)
      // A program's key depends on whether an offscreen target is bound, so the compile binds one, as the build does.
      const offscreen = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false })
      renderer.setRenderTarget(offscreen)
      const compiling: Promise<unknown>[] = [renderer.compileAsync(room, camera)]
      if (warmups) compiling.push(renderer.compileAsync(warmups, camera))
      renderer.setRenderTarget(null)
      // compileAsync resolves before the links are done where the parallel compile extension is missing.
      await Promise.all([...compiling, untilLinked(renderer)])
      // A program's first use reads its log and its uniform table. One per frame keeps each frame short.
      for (const program of [...(renderer.info.programs ?? [])]) {
        program.getUniforms()
        await nextFrame()
      }
      timed('environment:links', linkStart)
      const buildStart = performance.now()
      const environment = pmrem.fromScene(room, ENVIRONMENT_SIGMA)
      timed('environment:build', buildStart)
      // The read below waits for the build's draws. The fence waits for them without holding the page.
      await untilDrawn(renderer)
      const { width, height } = environment
      const data = new Uint16Array(width * height * 4)
      await renderer.readRenderTargetPixelsAsync(environment, 0, 0, width, height, data)
      // A browser that cannot read half floats back leaves the buffer at zero, and the lit room is never black.
      if (data.some((value) => value !== 0)) sharedTexels = { data, width, height }
      settleLinks(renderer)
      offscreen.dispose()
      environment.dispose()
      room.dispose()
      pmrem.dispose()
      timed('environment:shared', start)
    } catch {
      // Each stage builds its own map.
    } finally {
      renderer?.dispose()
      renderer?.forceContextLoss()
    }
  })()
  return warming
}

/**
 * A soft studio environment map for lit materials. With the shared texels (warmEnvironment) it is a data texture
 * holding the same prefiltered map a build in this context gives, texel for texel. Without them the map is built
 * here, which blocks on its programs. The caller disposes it.
 */
export function createEnvironment(renderer: THREE.WebGLRenderer): Environment {
  if (sharedTexels) {
    const texture = new THREE.DataTexture(sharedTexels.data, sharedTexels.width, sharedTexels.height, THREE.RGBAFormat, THREE.HalfFloatType)
    // The settings PMREMGenerator gives its own target's texture.
    texture.name = 'PMREM.cubeUv'
    texture.mapping = THREE.CubeUVReflectionMapping
    texture.colorSpace = THREE.LinearSRGBColorSpace
    texture.magFilter = THREE.LinearFilter
    texture.minFilter = THREE.LinearFilter
    texture.generateMipmaps = false
    texture.needsUpdate = true
    return { texture, dispose: () => texture.dispose() }
  }
  const pmrem = new THREE.PMREMGenerator(renderer)
  const room = new RoomEnvironment()
  const environment = pmrem.fromScene(room, ENVIRONMENT_SIGMA)
  settleLinks(renderer)
  room.dispose()
  pmrem.dispose()
  return environment
}

/**
 * The product layer's render target: 4x multisampled, linear, and mipmapped for the composite's glyph decode. It is
 * half float where that format is renderable, so lit highlights keep values above 1.0 for the composite's shoulder,
 * and 8-bit elsewhere, with some banding in dark gradients. Only the colour is sampled, so the multisampled depth
 * is never resolved, which saves a depth blit every frame.
 */
export function createProductTarget(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const halfFloat = renderer.extensions.has('EXT_color_buffer_half_float') || renderer.extensions.has('EXT_color_buffer_float')
  const target = new THREE.WebGLRenderTarget(1, 1, {
    samples: 4,
    type: halfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
    colorSpace: THREE.LinearSRGBColorSpace,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: true,
    stencilBuffer: false,
  })
  target.resolveDepthBuffer = false
  return target
}
