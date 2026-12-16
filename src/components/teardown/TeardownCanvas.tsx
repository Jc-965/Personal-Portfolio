import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import type { ScreenKey, TeardownStory } from '../../content/teardown/types'
import { lenisRef } from '../../scroll/lenisRef'
import { pageScrollY } from '../../scroll/scrollSignal'
import { whenIdle, whenScrollRests } from '../../utils/whenIdle'
import { BITMAP_OPTIONS, ROOM_BITMAP_OPTIONS, TARGET_BAND, bitmapsFlip, createEnvironment, createProductTarget, createUploadQueue, settleLinks, timed, warmEnvironment, warmStage } from '../stage/gpu'
import { LAUNCH_MS, type ChapterView, type StageControl } from '../stage/stageHooks'
import { coveredBySketchbook, onSketchbookCover } from '../hero/heroCover'
import { sceneProgress } from '../hero/world'
import { buildCodeTexture } from './codeTexture'
import { COACH_BONES, jointsAt } from './coach'
import { BUILD_WAIT, FORM_MS, FRAME_SLACK, RESERVE_TIMEOUT, createCopyMask, createGlyphCells } from '../stage/canvas'
import { createComposite, setRooms } from '../stage/composite'
import { entryReveal, isChapter, stageEdges, stageTopAt } from '../stage/edges'
import { glideToward, type Glide } from '../stage/glide'
import { listenPointer, settle, type Interaction } from '../stage/interaction'
import type { CardShot } from '../stage/labels'
import { createProduct, type PlaneMesh } from './product'
import { ACT_SCREEN, FOCAL, anchorWorld, cardShots, coachWorld, poseAt, projectPoint, projectRect, type PlanePose, type Pose, type Vec3 } from './rig'
import { applyLensShift, toThreePosition, verticalFov } from './threeMap'
import { actAt, actWindows, localOf, previewProgress, smoother } from '../stage/timeline'

export interface TeardownFrame {
  /** Glided story progress, the value every visual and the act state follow. */
  progress: number
  /** Stage-relative CSS px per callout anchor, keyed `c:<act>:<callout>`, null when behind the camera. */
  anchors: Map<string, { x: number; y: number } | null>
  /** Each day-act card's label anchor, bounds, depth, develop, and opacity, in story order. */
  cards: CardShot[]
  /** The pose's explode, 0 assembled to 1 fully apart. Teardown holds the glass act's leaders until the stack has separated. */
  explode: number
  /** The phone's projected screen in stage CSS px, null while the screen is hidden. Teardown places the phone's click target on it. */
  phone: { left: number; top: number; width: number; height: number } | null
}

export interface TeardownCanvasProps {
  story: TeardownStory
  /** The teardown's track. Progress is measured against it. */
  track: HTMLElement
  onFrame: (frame: TeardownFrame) => void
  /**
   * First frame drawn with the textures its pose shows uploaded. `formMs` is how long the phone and the room take
   * to form from glyphs as the canvas appears, 0 when the scroll has not reached the formation yet.
   */
  onReady: (formMs: number) => void
  /** WebGL2 missing, a shader or framebuffer failed, or the context was lost. */
  onFallback: () => void
  /** Read on every scroll, so a view change maps progress anew without remounting the renderer. */
  view: { current: ChapterView }
  /** Set while the renderer runs and cleared on unmount. */
  control: { current: StageControl | null }
}

type Callbacks = Pick<TeardownCanvasProps, 'onFrame' | 'onReady' | 'onFallback'>

/** The key light's resting position in three.js space, and how far it swings with the pointer at the stage's edges. */
const KEY_REST: [number, number, number] = [-2.2, 2.6, 3]
const KEY_SWING: [number, number] = [4, 2.8]

type Loaded = { texture: THREE.Texture; ready: boolean; width: number; height: number; aspect: number }

/**
 * The product scene, its render target, and the composite. Throws after
 * disposing whatever it already made, so the caller only has to fall back.
 */
function createStage(renderer: THREE.WebGLRenderer, story: TeardownStory) {
  const disposers: (() => void)[] = []
  const dispose = () => disposers.splice(0).reverse().forEach((d) => d())
  try {
    const environment = createEnvironment(renderer)
    disposers.push(() => environment.dispose())

    const scene = new THREE.Scene()
    scene.environment = environment.texture
    // three.js world space: the camera sits on +z and looks along -z, so "front" is +z. A soft top light draws
    // the gradient along the frame, the low warm key lights the glass and the lenses, and the cool back-left
    // rim separates the silhouette from the glyph room.
    const sky = new THREE.HemisphereLight('#e1eeff', '#281e19', 0.38)
    const top = new THREE.DirectionalLight('#fff4e4', 1.5)
    top.position.set(0.4, 5, 2)
    const key = new THREE.DirectionalLight('#ffcf89', 1.45)
    key.position.set(...KEY_REST)
    const rim = new THREE.DirectionalLight('#accfff', 2.2)
    rim.position.set(-3, 1.4, -3)
    scene.add(sky, top, key, rim)

    const product = createProduct(story, environment.texture)
    disposers.push(() => product.dispose())
    scene.add(product.group)

    const target = createProductTarget(renderer)
    disposers.push(() => target.dispose())

    const composite = createComposite()
    disposers.push(() => composite.dispose())
    composite.material.uniforms.uProduct.value = target.texture

    const camera = new THREE.PerspectiveCamera(verticalFov(FOCAL), 1, 0.05, 40)
    const lights = [sky, top, key, rim].map((light) => ({ light, base: light.intensity }))
    return { scene, camera, product, target, composite, key, lights, dispose }
  } catch (error) {
    dispose()
    throw error
  }
}

/** The teardown's 3D stage. Per-frame state stays outside React, as in the hero's AsciiWorld. */
export default function TeardownCanvas({ story, track, onFrame, onReady, onFallback, view, control }: TeardownCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const callbacks = useRef<Callbacks>({ onFrame, onReady, onFallback })
  useEffect(() => { callbacks.current = { onFrame, onReady, onFallback } })

  useEffect(() => {
    const canvas = canvasRef.current
    const stage = canvas?.parentElement
    if (!canvas || !stage) return
    // React's development double mount runs this cleanup right after the first effect. Booting on a later frame,
    // once the shared environment map is ready, keeps that first mount from building a renderer and six programs
    // only to delete them.
    let cancelled = false
    let unmount: (() => void) | null = null
    let boot = 0
    let cancelWait: (() => void) | null = null
    warmEnvironment().then(() => {
      if (cancelled) return
      const build = () => { boot = requestAnimationFrame(() => { unmount = mount(canvas, stage, track, story, callbacks, view, control) }) }
      // The build takes tens of milliseconds, which a smooth scroll in progress would freeze for, so on the home
      // page it waits for the scroll to rest. The journey page shows the stage at once.
      if (view.current === 'journey') build()
      else cancelWait = whenScrollRests(build, BUILD_WAIT)
    })
    return () => {
      cancelled = true
      cancelWait?.()
      cancelAnimationFrame(boot)
      unmount?.()
    }
    // view and control are ref objects that Teardown creates once, so they never remount the renderer.
  }, [story, track, view, control])

  return <canvas ref={canvasRef} className="teardown__canvas" aria-hidden="true" />
}

/** Builds the renderer and runs the stage until the returned function is called. */
function mount(
  canvas: HTMLCanvasElement,
  stage: HTMLElement,
  track: HTMLElement,
  story: TeardownStory,
  callbacks: { current: Callbacks },
  view: TeardownCanvasProps['view'],
  control: TeardownCanvasProps['control'],
): () => void {
  const mountStart = performance.now()
  let failed = false
  let stop = () => {}
  const fail = (reason: unknown) => {
    if (failed) return
    failed = true
    stop()
    console.warn('[teardown] falling back to the DOM stage', reason)
    callbacks.current.onFallback()
  }

  let renderer: THREE.WebGLRenderer
  let gpu: ReturnType<typeof createStage>
  try {
    // The canvas is transparent where the composite's base fades out at the stage's edges, and the composite
    // writes premultiplied colour, which is what premultipliedAlpha tells the browser to expect.
    renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, premultipliedAlpha: true, depth: false, stencil: false, powerPreference: 'high-performance' })
  } catch (error) {
    fail(error)
    return () => {}
  }
  try {
    // The composite writes sRGB itself, and every lit material renders into the linear target.
    renderer.outputColorSpace = THREE.LinearSRGBColorSpace
    renderer.toneMapping = THREE.NoToneMapping
    renderer.setClearColor(0x000000, 0)
    renderer.debug.onShaderError = (gl, program, vertex, fragment) => {
      fail([gl.getProgramInfoLog(program), gl.getShaderInfoLog(vertex), gl.getShaderInfoLog(fragment)].filter(Boolean).join('\n'))
    }
    gpu = createStage(renderer, story)
    timed(`chapter:${story.id}:scene`, mountStart)
  } catch (error) {
    renderer.dispose()
    fail(error)
    return () => {}
  }
  const { scene, camera, product, target, composite, key, lights, dispose: disposeStage } = gpu
  const cu = composite.material.uniforms
  const planes: PlaneMesh[] = [product.screen, ...product.cards]

  const windows = actWindows(story.acts)
  const actBackdrops = story.acts.map((a) => a.backdrop)
  // Screens and the code layer turn away from the camera in the exploded fan, and up to 16x keeps their UI text
  // sharp there. Rooms are sampled only through textureLod, which has no derivatives, so the value does not
  // apply to them.
  const anisotropy = Math.min(16, renderer.capabilities.getMaxAnisotropy())
  const images = new THREE.ImageLoader()
  const owned: THREE.Texture[] = []
  const drawingBuffer = new THREE.Vector2(1, 1)
  // The composite and every product plane draw glyphs.
  const glyphs = createGlyphCells([cu, ...planes.map((plane) => plane.material.uniforms)])
  let code: THREE.CanvasTexture | null = null
  let narrow = stage.clientWidth < 768
  let width = 1
  let height = 1
  let trackTop = 0
  let trackHeight = 1
  let scrollY = 0
  /** Whether the stage meets another pinned stage above and below, measured with the track. */
  let joinTop = false
  let joinBottom = false
  let progress = 0
  let glide: Glide = { value: 0, velocity: 0 }
  let visible = false
  /** Set when the track leaves the viewport: the next draw runs once at the final progress even though the track is off screen. */
  let flush = false
  let lost = false
  let disposed = false
  let compiled = false
  /** The CSS size and pixel ratio the canvas and the render target were last sized for, empty before the first measure. */
  let sized = ''
  /** Set when the render target was resized, so the next bind checks it before anything draws into it. */
  let verifyTarget = false
  /** The product target holds its full-size storage. A resize and releaseTarget free it. */
  let targetLive = false
  /** The track is within TARGET_BAND of the viewport. */
  let targetNear = false
  /** Another journey is open and the stage has no box. It draws nothing and holds no target until it has one again. */
  let hidden = false
  let cancelReserve: (() => void) | null = null
  /** The scene pass has drawn once, so its buffers, vertex arrays, and textures exist. */
  let sceneDrawn = false
  /** performance.now() of the launch click, -1 when no launch bump is playing. */
  let pulseStart = -1
  /** performance.now() the canvas first appeared mid-formation, -1 once the load-in has finished or never ran. */
  let formStart = -1
  // Releasing an offscreen renderer must not replay the first-visit formation.
  const resuming = track.classList.contains('is-gl')
  let ready = false
  let raf = 0
  let lastPaint = 0
  let frameInterval = 1000 / 60
  let lastAct = -1
  let copyDirty = true
  const copyMask = createCopyMask(stage, cu, false)
  const interaction: Interaction = { dragYaw: 0, tiltX: 0, tiltY: 0 }
  const goal: Interaction = { dragYaw: 0, tiltX: 0, tiltY: 0 }

  stop = () => { cancelAnimationFrame(raf); raf = 0; lastPaint = 0 }

  const pendingBitmaps = new Set<ImageBitmap>()
  const requests = new AbortController()
  /**
   * True while the launch pulse plays on a stage that has already appeared. Lenis holds the scroll for the pulse
   * (useJourneyView.open), so no texture still queued can come on screen before it ends, and an upload during it
   * costs the pulse a frame.
   */
  const launchHolds = () => ready && !!lenisRef.current && pulseStart >= 0 && performance.now() - pulseStart < LAUNCH_MS
  const uploads = createUploadQueue(() => !disposed && !failed, () => compiled, launchHolds)
  const start = () => { if (!raf && (visible || flush) && compiled && !document.hidden && !lost && !failed && !disposed) raf = requestAnimationFrame(draw) }

  /**
   * Loads an sRGB, mipmapped image texture and queues its upload, so first use never stalls a frame. Where bitmaps
   * flip at decode, the image decodes off the main thread into an ImageBitmap. An image element decodes inside
   * texImage2D on the main thread instead, about 15 ms of a 1320x2868 screen's upload. The bitmap is closed once
   * uploaded, since three uploads a texture again only when its version changes, and nothing here bumps it after the
   * first upload. A failed load leaves the texture unready.
   */
  const load = (src: string, urgent: boolean, bitmapOptions: ImageBitmapOptions): Loaded => {
    const texture = new THREE.Texture()
    texture.colorSpace = THREE.SRGBColorSpace
    texture.anisotropy = anisotropy
    owned.push(texture)
    const entry: Loaded = { texture, ready: false, width: 1, height: 1, aspect: 16 / 9 }
    const upload = (image: ImageBitmap | HTMLImageElement, width: number, height: number) => {
      if (disposed || failed) { if ('close' in image) image.close(); return }
      if ('close' in image) pendingBitmaps.add(image)
      uploads.add(() => {
        entry.width = width
        entry.height = height
        entry.aspect = width / Math.max(1, height)
        texture.image = image
        texture.needsUpdate = true
        renderer.initTexture(texture)
        if ('close' in image) { image.close(); pendingBitmaps.delete(image) }
        entry.ready = true
        start()
      }, urgent)
    }
    bitmapsFlip().then((flips) => {
      if (disposed || failed) return
      if (!flips) {
        images.load(src, (image) => upload(image, image.naturalWidth, image.naturalHeight), undefined, () => undefined)
        return
      }
      fetch(src, { signal: requests.signal })
        .then((response) => (response.ok ? response.blob() : Promise.reject(new Error(`${response.status} ${src}`))))
        .then((blob) => createImageBitmap(blob, bitmapOptions))
        .then((bitmap) => {
          texture.flipY = false
          upload(bitmap, bitmap.width, bitmap.height)
        })
        .catch(() => undefined)
    })
    return entry
  }
  // The arrival's screen and room upload first, since the canvas appears as soon as the pose it shows is ready.
  const screens = new Map<ScreenKey, Loaded>()
  const requestScreen = (key: ScreenKey) => {
    if (screens.has(key)) return
    const screen = story.screens.find((screen) => screen.key === key)
    if (!screen) return
    // The display fits inside the stage even in close-up. Keep at least half the source
    // resolution for rotation and resizing, and use the full image on tall HiDPI displays.
    const pixels = Math.ceil(window.innerHeight * Math.min(2, window.devicePixelRatio || 1))
    const resizeHeight = Math.max(Math.ceil(screen.height / 2), pixels)
    const options: ImageBitmapOptions = resizeHeight < screen.height
      ? { ...BITMAP_OPTIONS, resizeHeight, resizeQuality: 'high' }
      : BITMAP_OPTIONS
    screens.set(key, load(screen.src, key === ACT_SCREEN.arrival, options))
  }
  requestScreen(ACT_SCREEN.arrival)
  const rooms: (Loaded | null)[] = story.backdrops.map(() => null)
  const requestRoom = (index: number | null) => {
    if (index === null || index < 0 || index >= rooms.length || rooms[index]) return
    rooms[index] = load(story.backdrops[index].src, index === actBackdrops[0], ROOM_BITMAP_OPTIONS)
  }
  requestRoom(actBackdrops[0])
  // The code layer first shows in the glass act, so its canvas build and upload wait for an idle period, and for
  // the launch pulse to end, instead of joining the mount.
  let codeRetry = 0
  const uploadCode = () => {
    if (code || disposed || failed) return
    if (launchHolds()) {
      codeRetry = window.setTimeout(() => whenIdle(uploadCode, 2000), LAUNCH_MS)
      return
    }
    const source = buildCodeTexture(story.code, story.codeSource)
    if (!source) return
    code = new THREE.CanvasTexture(source)
    code.colorSpace = THREE.SRGBColorSpace
    code.anisotropy = anisotropy
    renderer.initTexture(code)
    product.code.material.uniforms.uMap.value = code
    start()
  }
  let journeyRequested = false
  const requestJourney = () => {
    if (view.current !== 'journey' || journeyRequested) return
    journeyRequested = true
    // The preview shows only the arrival, so the other screens and rooms load once the journey opens, ahead of
    // their acts.
    story.screens.forEach((screen) => requestScreen(screen.key))
    actBackdrops.forEach(requestRoom)
    fontsReady.then(() => whenIdle(uploadCode, 2000), () => whenIdle(uploadCode, 2000))
  }

  const measureCopy = () => {
    copyDirty = false
    copyMask.measure()
  }

  /** Plane uniforms. A plane whose texture has not arrived stays hidden instead of drawing black. */
  const applyPlane = (mesh: PlaneMesh, plane: PlanePose | undefined) => {
    const u = mesh.material.uniforms
    let opacity = plane?.opacity ?? 0
    if (plane && plane.texture !== 'code') {
      const screen = screens.get(plane.texture)
      if (screen?.ready) {
        u.uMap.value = screen.texture
        u.uTexSize.value.set(screen.width, screen.height)
        u.uDevelop.value = plane.develop
      } else opacity = 0
    } else if (!code) opacity = 0
    u.uOpacity.value = opacity
    mesh.visible = opacity > 0.001
  }

  const applyComposite = (pose: Pose, aspect: number) => {
    setRooms(cu, rooms, story.backdrops, pose.backdrop)
    cu.uPointer.value.set(interaction.tiltX, -interaction.tiltY)
    // The room prints in from, and dissolves back into, the product's place, in device px from the bottom left.
    const at = projectPoint(pose, pose.phone.pos, aspect)
    cu.uReveal.value = pose.backdrop.reveal
    cu.uRevealAt.value.set(at ? at.x * drawingBuffer.x : drawingBuffer.x / 2, at ? (1 - at.y) * drawingBuffer.y : drawingBuffer.y / 2)
    cu.uDecode.value = pose.decode
    cu.uGather.value = pose.gather
    cu.uCoach.value = pose.coach.amount
    if (pose.coach.amount <= 0.01) return
    // Skeleton in device px with the origin at the bottom left, as gl_FragCoord counts.
    const toDevice = (point: Vec3): [number, number] => {
      const at = projectPoint(pose, point, aspect)
      return at ? [at.x * drawingBuffer.x, (1 - at.y) * drawingBuffer.y] : [-1e5, -1e5]
    }
    const joints = coachWorld(pose, jointsAt(story.pose, pose.coach.frame)).map(toDevice)
    const bones = cu.uBones.value as Float32Array
    COACH_BONES.forEach(([i, k], n) => bones.set([...joints[i], ...joints[k]], n * 4))
    const centre = projectPoint(pose, pose.coach.pos, aspect)
    const pixelsPerUnit = centre ? (drawingBuffer.y / 2) * FOCAL / centre.depth : 0
    cu.uHead.value.set(joints[0][0], joints[0][1], 0.07 * pose.coach.scale * pixelsPerUnit)
  }

  /**
   * Binds the product target, which allocates its storage when it has none, and checks it once after a resize.
   * Returns false after failing the stage on an incomplete target.
   */
  const bindTarget = () => {
    renderer.setRenderTarget(target)
    targetLive = true
    if (!verifyTarget) return true
    // three raises no error for an incomplete target (for example, multisampled RGBA16F unsupported at 4
    // samples), and drawing into one leaves the phone invisible. setRenderTarget rebuilds the framebuffers
    // after a resize and binds the multisampled one, so the check sees the attachments a frame draws into.
    // The check blocks until the GPU process has run every queued command, so it runs after the mount's
    // environment render and program links have finished, and not in measure.
    verifyTarget = false
    const gl = renderer.getContext()
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE) return true
    renderer.setRenderTarget(null)
    fail('the product render target is incomplete')
    return false
  }
  /**
   * Allocates the product target in an idle period once the track is near, so the allocation and its check are
   * over before the first frame that draws the scene. A draw that comes first allocates it in bindTarget.
   */
  const reserveTarget = () => {
    if (targetLive || cancelReserve || !compiled || !sized) return
    cancelReserve = whenIdle(() => {
      cancelReserve = null
      if (disposed || failed || lost || targetLive || !targetNear) return
      if (bindTarget()) renderer.setRenderTarget(null)
    }, RESERVE_TIMEOUT)
  }
  /**
   * Frees the product target's storage once the track is beyond the band and its last frame has drawn. No pass
   * samples the target before the next scene pass draws into it, and three allocates it again on that bind.
   */
  const releaseTarget = () => {
    if (!targetLive || targetNear || visible || flush) return
    target.dispose()
    targetLive = false
  }

  const draw = (now: number) => {
    raf = 0
    if (disposed || failed || lost || (!visible && !flush) || document.hidden || coveredBySketchbook() || !compiled) return
    if (lastPaint && now - lastPaint < frameInterval - FRAME_SLACK) { raf = requestAnimationFrame(draw); return }
    const dt = lastPaint ? Math.min(0.1, (now - lastPaint) / 1000) : 0
    lastPaint = now
    if (copyDirty) measureCopy()
    const easing = settle(interaction, goal, dt)
    glide = glideToward(glide, progress, dt)
    const aspect = width / height
    // The launch bump is a sine over LAUNCH_MS from the click, so it starts and ends at rest.
    const launch = pulseStart < 0 ? 1 : Math.min(1, (now - pulseStart) / LAUNCH_MS)
    if (launch >= 1) pulseStart = -1
    const push = launch < 1 ? Math.sin(Math.PI * launch) : 0
    const posed = poseAt({ progress: glide.value, windows, backdrops: actBackdrops, narrow, aspect, interaction, poseFrames: story.pose.frames, push })
    // The base fades where the stage meets the page and stays hard where it meets another stage (edges.ts), and an
    // entering stage prints its room before the pin.
    const edges = stageEdges(stageTopAt(scrollY, trackTop, trackHeight, height), height, joinTop, joinBottom)
    cu.uEdge.value.set(edges.top, edges.bottom, edges.base)
    const entry = entryReveal(edges.approach, localOf(windows, 'arrival', glide.value))
    const pose = entry > posed.backdrop.reveal ? { ...posed, backdrop: { ...posed.backdrop, reveal: entry } } : posed
    requestRoom(pose.backdrop.a)
    requestRoom(pose.backdrop.b)
    const nextAct = windows.findIndex((w) => glide.value < w.start)
    if (view.current === 'journey' && nextAct >= 0) requestRoom(actBackdrops[nextAct])
    const act = actAt(windows, glide.value).index
    if (act !== lastAct) { lastAct = act; copyDirty = true }

    product.update(pose)
    for (const { light, base } of lights) light.intensity = base * pose.bodyLight
    scene.environmentIntensity = pose.bodyLight
    // The warm key light swings with the pointer, so the frame's edges and the glass catch it as the pointer moves.
    key.position.set(KEY_REST[0] + interaction.tiltX * KEY_SWING[0], KEY_REST[1] - interaction.tiltY * KEY_SWING[1], KEY_REST[2])
    applyPlane(product.screen, pose.screen)
    applyPlane(product.code, pose.code)
    product.cards.forEach((card, i) => applyPlane(card, pose.cards[i]))
    camera.aspect = aspect
    camera.position.fromArray(toThreePosition(pose.camera.pos))
    camera.updateProjectionMatrix()
    camera.projectionMatrix.fromArray(applyLensShift(camera.projectionMatrix.toArray(), pose.camera.shift, aspect))
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
    // A canvas that first appears after the scroll has passed the start of the formation forms the phone and the
    // room from glyphs over FORM_MS anyway, so they load in as characters instead of cutting in finished.
    const form = formStart < 0 ? 1 : Math.min(1, (now - formStart) / FORM_MS)
    if (form >= 1) formStart = -1
    const formed = smoother(form)
    applyComposite(form < 1 ? { ...pose, decode: Math.min(pose.decode, formed), gather: Math.min(pose.gather, formed), backdrop: { ...pose.backdrop, reveal: Math.min(pose.backdrop.reveal, formed) } } : pose, aspect)
    copyMask.apply(windows, glide.value, narrow, height, renderer.getPixelRatio())

    if (sceneDrawn && cu.uGather.value === 0 && cu.uDecode.value === 0) {
      // The composite scales the product's glyphs by uGather and takes none of its resolved texels at uDecode 0,
      // so no pixel reads the target and the scene pass is skipped. The world matrices still update, as the
      // pass would have left them.
      scene.updateMatrixWorld()
    } else {
      if (!bindTarget()) return
      target.texture.generateMipmaps = cu.uDecode.value < 1
      renderer.render(scene, camera)
      target.texture.generateMipmaps = true
      renderer.setRenderTarget(null)
      if (!sceneDrawn) {
        sceneDrawn = true
        timed(`chapter:${story.id}:first-scene-pass`, mountStart)
      }
    }
    renderer.render(composite.scene, composite.camera)
    if (failed) return

    const anchors = new Map<string, { x: number; y: number } | null>()
    const toPx = (point: Vec3) => {
      const at = projectPoint(pose, point, aspect)
      return at ? { x: at.x * width, y: at.y * height } : null
    }
    story.acts.forEach((act, a) => act.callouts.forEach((callout, c) => anchors.set(`c:${a}:${c}`, toPx(anchorWorld(pose, callout.anchor)))))
    const screenRect = pose.screen.opacity > 0.05 ? projectRect(pose, pose.screen, aspect) : null
    const phone = screenRect
      ? { left: screenRect.left * width, top: screenRect.top * height, width: (screenRect.right - screenRect.left) * width, height: (screenRect.bottom - screenRect.top) * height }
      : null
    callbacks.current.onFrame({ progress: glide.value, anchors, cards: cardShots(pose, aspect, width, height), explode: pose.explode, phone })

    // The canvas appears once the textures this pose shows are uploaded. The rest keep uploading one per frame,
    // and a plane or a room whose texture has not arrived stays hidden until it does.
    const roomShown = (index: number) => index < 0 || !!rooms[index]?.ready
    const screenShown = pose.screen.texture === 'code' || !!screens.get(pose.screen.texture)?.ready
    if (!ready && screenShown && roomShown(pose.backdrop.a) && roomShown(pose.backdrop.b)) {
      ready = true
      // This frame drew under the canvas's zero opacity, so the load-in starts from nothing on the next one.
      const forming = !resuming && pose.decode > 0.01
      if (forming) formStart = now
      callbacks.current.onReady(forming ? FORM_MS : 0)
    }
    // Scroll, pointer input, and texture loads restart the loop, so it runs on only while the track is visible and
    // the glide or an interaction is still moving, or an act change has left the copy mask to measure.
    flush = false
    if (visible && (easing || glide.value !== progress || copyDirty || push > 0 || formStart >= 0)) raf = requestAnimationFrame(draw)
    else lastPaint = 0
    if (!visible) releaseTarget()
  }

  const onScroll = () => {
    if (!sized || hidden) return
    const y = pageScrollY()
    scrollY = y
    const fraction = sceneProgress(y - trackTop, trackHeight, height)
    progress = view.current === 'preview' ? previewProgress(fraction, story.acts) : fraction
    const wasVisible = visible
    visible = y + window.innerHeight > trackTop && y < trackTop + trackHeight
    // Arriving from off screen starts at the scroll position instead of gliding through every act in between.
    if (visible && !wasVisible) glide = { value: progress, velocity: 0 }
    // Leaving lands the glide on the final progress and draws that frame once, so data-act and the copy settle on
    // the end state instead of wherever the glide was when the track left the viewport.
    if (wasVisible && !visible) { glide = { value: progress, velocity: 0 }; flush = true }
    const band = window.innerHeight * TARGET_BAND
    targetNear = y + window.innerHeight + band > trackTop && y - band < trackTop + trackHeight
    if (targetNear) reserveTarget()
    if (visible || flush) start()
    else { stop(); releaseTarget() }
  }
  const measure = () => {
    if (disposed || lost || failed) return
    const rect = stage.getBoundingClientRect()
    if (!rect.width || !rect.height) {
      hidden = true
      visible = false
      flush = false
      targetNear = false
      stop()
      releaseTarget()
      return
    }
    hidden = false
    width = rect.width
    height = rect.height
    narrow = width < 768
    frameInterval = 1000 / (narrow ? 45 : 60)
    const pixelRatio = Math.min(width > 1800 ? 1.75 : 2, window.devicePixelRatio || 1)
    // Setting the canvas size reallocates its drawing buffer even when the size is unchanged, and measure runs
    // again for every observed resize and for the font load, so the canvas and the target resize only on change.
    const size = `${width}x${height}@${pixelRatio}`
    if (size !== sized) {
      sized = size
      renderer.setPixelRatio(pixelRatio)
      renderer.setSize(width, height, false)
      renderer.getDrawingBufferSize(drawingBuffer)
      target.setSize(drawingBuffer.x, drawingBuffer.y)
      targetLive = false
      cu.uRes.value.copy(drawingBuffer)
      verifyTarget = true
    }
    measureCopy()
    glyphs.apply(narrow, pixelRatio)

    trackTop = track.getBoundingClientRect().top + window.scrollY
    trackHeight = track.offsetHeight
    joinTop = isChapter(track.previousElementSibling)
    joinBottom = isChapter(track.nextElementSibling)
    lastPaint = 0
    onScroll()
  }

  const onLost = () => {
    lost = true
    fail('the WebGL context was lost')
  }
  const stopWatchingCover = onSketchbookCover(covered => { if (covered) stop(); else start() })
  const onVisibility = () => { lastPaint = 0; if (document.hidden) stop(); else start() }
  control.current = {
    pulse: () => { pulseStart = performance.now(); start() },
    sync: () => {
      requestJourney()
      measure()
      glide = { value: progress, velocity: 0 }
      start()
    },
  }

  const primeTarget = createProductTarget(renderer)
  const cancelWarm = warmStage(renderer, {
    scene,
    camera,
    target,
    primeTarget,
    composite,
    alive: () => !disposed && !failed,
    done: () => {
      compiled = true
      timed(`chapter:${story.id}:programs`, mountStart)
      uploads.start()
      if (targetNear) reserveTarget()
      start()
    },
  })

  const resizeObserver = new ResizeObserver(measure)
  const fontsReady = document.fonts ? document.fonts.load('500 12px "JetBrains Mono"') : Promise.resolve([])
  // The first measure sizes the canvas, which allocates its drawing buffer. It runs on the next frame, through
  // the observer's first callback, so that allocation and the scene build above never share one long frame.
  const sizing = requestAnimationFrame(() => {
    resizeObserver.observe(stage)
    resizeObserver.observe(track)
    // Rebuild the atlas once the font loads, since a fallback font can have the same cell metrics but different
    // glyph shapes.
    fontsReady.then(() => { glyphs.invalidate(); measure(); requestJourney() }, requestJourney)
  })
  window.addEventListener('scroll', onScroll, { passive: true })
  window.addEventListener('resize', onScroll, { passive: true })
  const stopPointer = listenPointer(stage, goal, start)
  document.addEventListener('visibilitychange', onVisibility)
  canvas.addEventListener('webglcontextlost', onLost)

  return () => {
    disposed = true
    requests.abort()
    pendingBitmaps.forEach((bitmap) => bitmap.close())
    pendingBitmaps.clear()
    uploads.clear()
    control.current = null
    stop()
    cancelWarm()
    cancelAnimationFrame(sizing)
    window.clearTimeout(codeRetry)
    cancelReserve?.()
    resizeObserver.disconnect()
    window.removeEventListener('scroll', onScroll)
    window.removeEventListener('resize', onScroll)
    stopPointer()
    stopWatchingCover()
    document.removeEventListener('visibilitychange', onVisibility)
    canvas.removeEventListener('webglcontextlost', onLost)
    owned.forEach((texture) => texture.dispose())
    glyphs.dispose()
    code?.dispose()
    primeTarget.dispose()
    if (!lost) {
      settleLinks(renderer)
      // A hot reload remounts on the same canvas, whose context keeps the unpack flags the last texture upload
      // set. The next renderer allocates its default 3D textures first, and texImage3D rejects both flags.
      const gl = renderer.getContext()
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    }
    disposeStage()
    renderer.dispose()
    if (!lost) renderer.forceContextLoss()
  }
}
