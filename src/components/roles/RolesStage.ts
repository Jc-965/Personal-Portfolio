/**
 * The Journey section's one renderer. It creates its own canvas in `host`, fixed to the viewport behind the
 * section's content, and removes it on dispose. A canvas whose context was forced lost cannot give a new renderer
 * a context, so every boot, including one after a release or a hot reload, needs a fresh element.
 *
 * On the home page it draws each visible row's island into that row's slot through the viewport and scissor, and
 * leaves the rest of the canvas clear so the page shows between islands. Slot offsets are measured on resize and
 * each frame derives the drawn rectangles from the scroll, so no frame reads layout. Every world draws through the
 * shared stage composite (stage/composite.ts), so it can form from glyphs and dissolve into them like a project's
 * centrepiece. On a journey page the world stands on the site's near-black base, with no room around it.
 *
 * Opening and closing are one flight of the same world. Its rectangle grows from the row's slot to the whole
 * screen, or shrinks back, while IslandFrame.view carries its camera between the two poses. It breaks
 * into glyphs as it leaves, flies as a loose cloud of them, and resolves as it lands. Its parts move to the other
 * arrangement only while it is glyphs (IslandFrame.parts), so no part is seen to jump. A black cover fades in between the rows' worlds and the flying one as the page's content fades, and lifts as the content
 * returns. The page changes under the flight, once the content it replaces has faded (useRolesView).
 * A switch between roles has no slot to fly from, so it dissolves the open world into glyphs and forms the next one
 * in place, as a direct load does.
 *
 * The loop draws only while something moves: the scroll, the pointer, a press, an easing, or a scene that reports
 * busy. Scenes build one at a time (pump), nearest the viewport first, so a world is usually ready before its row
 * arrives and no compile runs during a scroll. Built scenes stay built until the stage is disposed. Each world
 * lights itself and draws its own shadow map (worldkit/studio.ts), so the renderer has no lights, shadow maps, or
 * environment map.
 *
 * The product target holds storage only while a journey is open or a slot is within TARGET_BAND of the viewport
 * (releaseStorage), and a world holds its shadow map only while its row is within a viewport of the screen. The
 * canvas is hidden while it holds no picture.
 */
import * as THREE from 'three'
import { coveredBySketchbook, onSketchbookCover } from '../hero/heroCover'
import { sceneProgress } from '../hero/world'
import { FRAME_SLACK, RESERVE_TIMEOUT, createGlyphCells } from '../stage/canvas'
import { glideToward, type Glide } from '../stage/glide'
import { LABEL_DROP, type CardShot } from '../stage/labels'
import { dragYawAt } from '../stage/interaction'
import { actWindows, approach, localOf, ramp, smoother } from '../stage/timeline'
import { createFollowGate } from '../../utils/pacing'
import { savesData, whenIdle } from '../../utils/whenIdle'
import { BITMAP_OPTIONS, LINK_POLLS, PRIME_BUDGET, TARGET_BAND, bitmapsFlip, createProductTarget, linkGate, primePipelines, settleLinks, timed, untilLinked, warmEnvironment } from '../stage/gpu'
import { createComposite } from '../stage/composite'
import { regionAt } from './worldkit/rig'
import { DEPART_MS, FADE_MS, FLIGHT_MS, FORM_MS, LEAVE_MS, RETURN_MS } from './timing'
import type { IslandFrame, IslandOutput, IslandScene, RoleFacts, RoleStory } from './types'

/** Time constants of the pointer easing, seconds. */
const EASE = { tilt: 0.3, hover: 0.2, drag: 0.2 }
/** Viewport-heights beyond the viewport at which a slot's scene starts loading. */
const LOAD_MARGIN = 1
/** Viewport-heights beyond the viewport within which a resting page builds scenes ahead of need. */
const PREPARE_MARGIN = 3
/** Milliseconds without a scroll event after which the page counts as resting. */
const REST_MS = 140
/** The priming budget of a scene built ahead of need, ms. Its row is still away, so it can take longer. */
const PRIME_AHEAD = 3000
/** The longest step a flight takes in one frame, seconds, so a late frame slows the flight and never skips it ahead. */
const FLIGHT_STEP = 0.034
/**
 * The phases of a flight's glyphs, as shares of its progress: the world has dissolved by `out`, starts to resolve at
 * `in`, and its parts move between `from` and `to`, while no part of it is drawn solid.
 */
const CLOUD = { out: 0.4, in: 0.5, from: 0.3, to: 0.6 }
/** How gathered the cloud stays at its loosest, 0 to 1. The world's shape stays readable all the way. */
const CLOUD_GATHER = 0.82
/** The opacity of the pixels under a world's glyphs, so it keeps its brightness while it is not solid. */
const BODY = 0.62
/** A flight's ease: it leaves quickly and takes most of its time to settle. */
const travel = (t: number) => smoother(1 - Math.pow(1 - t, 1.5))
/** An sRGB hex colour in linear light, for a role's accent as the glyph tint. */
const linearOf = (hex: string): [number, number, number] => {
  const c = new THREE.Color(hex)
  return [c.r, c.g, c.b]
}
/** A hidden panel's shot: no anchor, so its label keeps its place and stays off. */
const HIDDEN_SHOT: CardShot = { anchor: null, rect: null, depth: Infinity, develop: 0, opacity: 0 }
/** The longest a neighbouring role's module request waits for an idle period, ms. */
const WARM_TIMEOUT = 2000

/** A rectangle in CSS px. */
export interface Rect {
  left: number
  top: number
  width: number
  height: number
}

export interface RoleEntry {
  story: RoleStory
  facts: RoleFacts
}

export interface StageFrame {
  /** Glided journey progress. */
  progress: number
  /** Viewport CSS px per anchor key, null when hidden or behind the camera. */
  anchors: Map<string, { x: number; y: number } | null>
  panels: CardShot[]
  /** The lowest projected point of what the island shows, viewport px from the top, 0 when nothing projects. */
  floor: number
}

export interface JourneyOptions {
  track: HTMLElement
  stage: HTMLElement
  onFrame(frame: StageFrame): void
  /** The first frame drawn with the island ready. */
  onReady(): void
}

export interface RolesStage {
  setSlot(id: string, el: HTMLElement | null): void
  /** Remeasures every slot and the journey track, for a layout change the stage cannot observe. */
  measure(): void
  /**
   * Starts opening `id` while the home page is still laid out, and returns the milliseconds after which the page
   * should change and openJourney follow. With `flies`, the world leaves its row's slot at once.
   */
  launch(id: string, flies: boolean): number
  /** Attaches the laid-out journey page. After a launch it joins the flight, and otherwise the world forms in place. */
  openJourney(id: string, options: JourneyOptions): void
  /** Dissolves the open journey into glyphs over LEAVE_MS, and holds it there until openJourney replaces it. */
  dissolve(): void
  /**
   * Starts closing the journey while its page is still laid out, and returns the milliseconds after which the page
   * should change and closeJourney follow. `to` is the viewport rectangle the row's slot will have, or null when it
   * will be off screen, which ends the journey without a flight.
   */
  returnHome(to: Rect | null): number
  /** Joins the laid-out home page: the rows draw again, and the world lands in its slot. */
  closeJourney(): void
  /** Forwards a journey choice to the open world. */
  command(name: string, value: string): void
  dispose(): void
}

interface Island {
  entry: RoleEntry
  status: 'idle' | 'loading' | 'ready' | 'failed'
  scene: IslandScene | null
  slot: HTMLElement | null
  /** The slot's page offset and size in CSS px. */
  page: Rect
  pointer: { x: number; y: number; inside: boolean }
  tiltX: number
  tiltY: number
  hover: number
  goalX: number
  goalY: number
  /** True while the island's pointer state eased this frame, so its scene may have moved. */
  stirred: boolean
  /** True once the island's shadow map has been drawn for its current scene. */
  shadowed: boolean
  /** True once a frame has drawn the island's scene, so its studio may hold a shadow map. */
  mapped: boolean
  /** The frame time its world started forming from glyphs, or -1, and whether it has formed. */
  formStart: number
  formed: boolean
  /** The parts' progress from the row's arrangement to the story's, linear, 0 to 1. */
  parts: number
  /** The story progress the parts show, and whether it follows the open journey's scroll. A close leaves it held. */
  told: number
  follows: boolean
  /** Listeners on the slot, removed when the slot changes. */
  detach: (() => void) | null
}

export function createRolesStage(host: HTMLElement, entries: RoleEntry[], onFallback: () => void, onIslandFailed: (id: string) => void): RolesStage | null {
  const bootStart = performance.now()
  const canvas = document.createElement('canvas')
  canvas.className = 'roles__canvas'
  canvas.setAttribute('aria-hidden', 'true')
  // The canvas holds no picture until a frame draws a world on it (`shown`, in draw).
  canvas.style.visibility = 'hidden'
  host.appendChild(canvas)
  let renderer: THREE.WebGLRenderer
  try {
    // Only the pixel-aligned composite draws to the canvas. The product target has its own 4x MSAA and depth
    // buffer, so the canvas needs neither.
    renderer = new THREE.WebGLRenderer({ canvas, antialias: false, depth: false, stencil: false, alpha: true, premultipliedAlpha: true, powerPreference: 'high-performance' })
  } catch (error) {
    console.warn('[roles] the Journey falls back to posters: no WebGL context', error)
    canvas.remove()
    return null
  }
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  // The worlds draw their own shadow maps (worldkit/studio.ts), so three's are off. A world redraws its map only in
  // a frame that sets shadowMap.needsUpdate: every journey frame, since the scroll moves the scene, and a home frame
  // in which the island moved. Scrolling the home page moves only the slot, which leaves the map valid.
  renderer.shadowMap.enabled = false
  renderer.shadowMap.autoUpdate = false
  renderer.setClearColor(0x000000, 0)
  renderer.autoClear = false

  let failed = false
  let disposed = false
  let lost = false
  const fail = (reason: string) => {
    if (failed) return
    console.warn(`[roles] the Journey falls back to posters: ${reason}`)
    failed = true
    cancelAnimationFrame(raf)
    onFallback()
  }
  /** The island whose programs are compiling or drawing, so a shader error fails that island alone. */
  let current: Island | null = null
  renderer.debug.onShaderError = (gl, program, vertex, fragment) => {
    console.warn('[roles]', [gl.getProgramInfoLog(program), gl.getShaderInfoLog(vertex), gl.getShaderInfoLog(fragment)].filter(Boolean).join('\n'))
    if (current) {
      console.warn(`[roles] ${current.entry.story.id} falls back to its poster`)
      current.status = 'failed'
      onIslandFailed(current.entry.story.id)
      pumpAtRest()
    } else fail('a shared shader failed to compile')
  }

  const target = createProductTarget(renderer)
  /**
   * The target bound while programs compile. three keys a program on whether an offscreen target is bound, not on
   * which one, so compiling against this unsized twin gives the programs the product target's draws use without
   * allocating the product target's storage.
   */
  const compileTarget = createProductTarget(renderer)
  const composite = createComposite()
  const cu = composite.material.uniforms
  cu.uProduct.value = target.texture
  cu.uCoach.value = 0
  cu.uCopyMask.value.set(0, 0, 0, 0)
  // A role world has no room, so the composite's room layer has zero gain and no textures.
  cu.uBackMix.value = 0
  cu.uBackGain.value = 0
  cu.uDecode.value = 1
  cu.uBody.value = BODY
  // The journey hides every other section, so the base is opaque to the stage's edges.
  cu.uEdge.value.set(0, 0, 1)
  cu.uGather.value = 1
  // Premultiplied over, so a flying world composites onto the rows' worlds and the cover under it.
  Object.assign(composite.material, { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor })
  const glyphs = createGlyphCells([cu])
  // The cover: a black quad over the whole canvas, drawn between the rows' worlds and a flying one.
  const coverMaterial = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, depthTest: false, depthWrite: false, toneMapped: false })
  const coverQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), coverMaterial)
  coverQuad.frustumCulled = false
  const coverScene = new THREE.Scene()
  coverScene.add(coverQuad)

  // Textures, memoized by source, decoded off the main thread where bitmaps flip at decode.
  const textures = new Map<string, { texture: THREE.Texture; ready: boolean; failed: boolean; aspect: number }>()
  const requests = new AbortController()
  const images = new THREE.ImageLoader()
  const load = (src: string) => {
    const cached = textures.get(src)
    if (cached) return cached
    const texture = new THREE.Texture()
    texture.colorSpace = THREE.SRGBColorSpace
    texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())
    const entry = { texture, ready: false, failed: false, aspect: 16 / 9 }
    textures.set(src, entry)
    const upload = (image: ImageBitmap | HTMLImageElement, width: number, height: number) => {
      if (disposed || failed) { if ('close' in image) image.close(); return }
      entry.aspect = width / Math.max(1, height)
      texture.image = image
      texture.needsUpdate = true
      renderer.initTexture(texture)
      if ('close' in image) image.close()
      entry.ready = true
      start()
    }
    // Mark the texture failed, so a scene waiting on it stops waiting.
    const fail = () => {
      if (disposed) return
      entry.failed = true
      start()
    }
    bitmapsFlip().then((flips) => {
      if (disposed) return
      if (!flips) {
        images.load(src, (image) => upload(image, image.naturalWidth, image.naturalHeight), undefined, fail)
        return
      }
      fetch(src, { signal: requests.signal })
        .then((response) => (response.ok ? response.blob() : Promise.reject(new Error(`${response.status} ${src}`))))
        .then((blob) => createImageBitmap(blob, BITMAP_OPTIONS))
        .then((bitmap) => {
          texture.flipY = false
          upload(bitmap, bitmap.width, bitmap.height)
        })
        .catch(fail)
    })
    return entry
  }

  const islands = new Map<string, Island>()
  for (const entry of entries) {
    islands.set(entry.story.id, {
      entry, status: 'idle', scene: null, slot: null,
      page: { left: 0, top: 0, width: 0, height: 0 },
      pointer: { x: 0, y: 0, inside: false },
      tiltX: 0, tiltY: 0, hover: 0, goalX: 0, goalY: 0, stirred: false, shadowed: false, mapped: false, formStart: -1, formed: false, parts: 0, told: 0, follows: false, detach: null,
    })
  }

  /** Programs whose first use (info logs and uniform table) has run, so no draw waits on it. */
  const warmed = new WeakSet<object>()
  /**
   * Compiles `object`'s programs for `island`'s scene without blocking, and resolves once each new program has linked
   * and had its first use, one program per frame. Programs are keyed on the kind of target they draw into, so the
   * compile runs with compileTarget bound (no tone mapping, linear output). A program compiled with the canvas bound
   * would not match the draw's and would compile again, synchronously, at the world's first draw. If a program fails,
   * `island` is marked failed and the promise never resolves.
   */
  const compileFor = (island: Island, object: THREE.Object3D): Promise<void> => {
    const scene = island.scene
    if (!scene) return Promise.resolve()
    // compile() creates every program synchronously, including the second program of a material shared by a mesh
    // and an instanced mesh, so the programs new since this call are exactly the ones to warm.
    const before = new Set(renderer.info.programs ?? [])
    renderer.setRenderTarget(compileTarget)
    const compiling = renderer.compileAsync(object, scene.camera, scene.scene)
    renderer.setRenderTarget(null)
    // compileAsync resolves before the links are done where the parallel compile extension is missing.
    const settled = untilLinked(renderer)
    const cold = (renderer.info.programs ?? []).filter((program) => !before.has(program) && !warmed.has(program))
    cold.forEach((program) => warmed.add(program))
    return Promise.all([compiling, settled]).then(() => new Promise<void>((resolve) => {
      const warm = () => {
        if (disposed || failed || island.status === 'failed') return
        const program = cold.shift()
        if (!program) { resolve(); return }
        current = island
        program.getUniforms()
        current = null
        requestAnimationFrame(warm)
      }
      warm()
    }))
  }

  /** Marks `island` failed, which shows its poster in the row and the journey, and moves the builds on. */
  const failIsland = (island: Island) => {
    island.status = 'failed'
    onIslandFailed(island.entry.story.id)
    pump()
  }

  /**
   * Imports, builds, compiles, and primes `island`'s scene. `ahead` marks a build that started before its row was
   * near. Such a build primes for longer, and stops priming once the row reaches the screen.
   */
  const loadScene = (island: Island, ahead = false) => {
    if (island.status !== 'idle') return
    island.status = 'loading'
    const id = island.entry.story.id
    const priming = () => !coveredBySketchbook() && !disposed && !failed && !lost && island.status === 'loading' && !(ahead && !journey && awayFrom(island, window.scrollY) === 0)
    const importStart = performance.now()
    island.entry.story.scene().then(async ({ default: factory }) => {
      timed(`roles:${id}:import`, importStart)
      // A module the browser already holds resolves within the task that asked for it. The build waits a frame, so
      // it never adds its time to the boot's or to the previous world's last step.
      await new Promise<void>((resolve) => { if (document.hidden) window.setTimeout(resolve, 0); else requestAnimationFrame(() => resolve()) })
      if (disposed || failed) return
      try {
        const buildStart = performance.now()
        island.scene = factory({
          renderer,
          load,
          // A scene that changed outside update (an async load, a click) has a stale shadow map.
          invalidate: () => { island.shadowed = false; start() },
          compile: (object) => compileFor(island, object),
          story: island.entry.story,
        })
        timed(`roles:${id}:build`, buildStart)
        // The world draws once its programs are ready and each material has drawn once offscreen, so its first
        // frame waits on neither a compile nor a pipeline state.
        const compileStart = performance.now()
        const built = island.scene
        const primed = compileFor(island, built.scene)
          .then(() => primePipelines(renderer, built.scene, built.camera, compileTarget, priming, ahead ? PRIME_AHEAD : PRIME_BUDGET))
        Promise.all([primed, built.prepared])
          .then(() => {
            timed(`roles:${id}:compile`, compileStart)
            // The priming draws leave a shadow map that holds one object. The world's first frame draws a full one.
            island.mapped = true
            dropShadowMaps(island)
            if (island.status !== 'loading') return
            island.status = 'ready'
            start()
            pump()
          })
          // A world left loading would hold back every build after it.
          .catch((error) => {
            if (disposed || island.status !== 'loading') return
            console.warn(`[roles] ${id} failed to prepare`, error)
            failIsland(island)
          })
      } catch (error) {
        console.warn(`[roles] ${id} failed to build`, error)
        failIsland(island)
      }
    }, (error) => {
      console.warn(`[roles] ${id} failed to load`, error)
      failIsland(island)
    })
  }

  // Sizes.
  let width = 1
  let height = 1
  let narrow = false
  let frameInterval = 1000 / 60
  let sized = ''
  /** The product target holds its full-size storage. A resize and releaseStorage free it. */
  let targetLive = false
  const buffer = new THREE.Vector2()
  const measureSlot = (island: Island) => {
    if (!island.slot) return
    const rect = island.slot.getBoundingClientRect()
    island.page = { left: rect.left, top: rect.top + window.scrollY, width: rect.width, height: rect.height }
  }
  /**
   * The journey being opened, open, or closed. The home page is laid out in `launch` and `land`, and the journey's
   * page in `open` and `close`. `page` is set from openJourney on. `fraction` is the scroll's progress, live while
   * open and held otherwise.
   */
  let journey: {
    id: string
    phase: 'launch' | 'open' | 'close' | 'land'
    page: JourneyOptions | null
    trackTop: number
    trackHeight: number
    fraction: number
    glide: Glide
    ready: boolean
  } | null = null
  const fractionNow = () => (journey ? sceneProgress(window.scrollY - journey.trackTop, journey.trackHeight, height) : 0)
  const measure = () => {
    if (disposed || failed) return
    width = Math.max(1, window.innerWidth)
    height = Math.max(1, window.innerHeight)
    narrow = width < 768
    // The capped rate for frames that do not follow the scroll: 45 a second on phones and 60 elsewhere.
    frameInterval = 1000 / (narrow ? 45 : 60)
    const pixelRatio = Math.min(width > 1800 ? 1.75 : 2, window.devicePixelRatio || 1)
    const size = `${width}x${height}@${pixelRatio}`
    if (size !== sized) {
      sized = size
      renderer.setPixelRatio(pixelRatio)
      renderer.setSize(width, height, false)
      renderer.getDrawingBufferSize(buffer)
      target.setSize(buffer.x, buffer.y)
      targetLive = false
    }
    cu.uRes.value.copy(buffer)
    cu.uPixelRatio.value = pixelRatio
    cu.uCopyNarrow.value = narrow ? 1 : 0
    glyphs.apply(narrow, pixelRatio)
    for (const island of islands.values()) measureSlot(island)
    if (journey?.page && journey.phase === 'open') {
      const { track } = journey.page
      journey.trackTop = track.getBoundingClientRect().top + window.scrollY
      journey.trackHeight = track.offsetHeight
    }
    lastPaint = 0
    start()
  }

  // The loop.
  let raf = 0
  let lastPaint = 0
  /** A scroll event arrived since the last drawn frame. */
  let scrolled = false
  let lastFrame = 0
  /** The animation frame before this one drew as a scroll-following frame. */
  let followedLast = false
  const keepsUp = createFollowGate()
  /** A project's journey is open and the canvas has no box. The stage draws nothing and holds no storage. */
  let hidden = false
  let compiled = false
  /** The journey's glyph transition: dissolving out before a switch, or forming in after one. */
  let glyph: { kind: 'leave' | 'form'; start: number } | null = null
  /**
   * The world's flight between its row's slot and the whole screen, with its progress from 0 to 1. `slot` is the
   * slot's viewport rectangle. A close aims at where the slot should be before the home page is laid out, and
   * `slip` is how far off that aim was, which the rest of the flight takes up.
   */
  let flight: { closing: boolean; t: number; slot: Rect; slip: { rect: Rect; view: number } | null } | null = null
  /** The black cover's progress, 0 clear to 1 opaque, and whether it has drawn, which builds its pipeline. */
  let cover = 0
  let coverDrawn = false
  /** A world's parts moved in the last frame, toward the arrangement of the page it is on. */
  let settling = false
  const start = () => { if (!raf && compiled && !disposed && !failed && !lost && !hidden && !document.hidden) raf = requestAnimationFrame(draw) }
  const project = new THREE.Vector3()
  const labelAt = new THREE.Vector3()
  /** Moves a flying world from the whole canvas to its rectangle, in clip space. */
  const placement = new THREE.Matrix4()

  const viewRect = (island: Island) => ({ left: island.page.left, top: island.page.top - window.scrollY, width: island.page.width, height: island.page.height })
  const onScreen = (rect: { top: number; height: number }, margin = 0) => rect.top < height * (1 + margin) && rect.top + rect.height > -height * margin

  /** True while a journey is up or a row's slot is within TARGET_BAND of the viewport, as onScreen measures it. */
  const storageWanted = () => {
    if (journey) return true
    const scroll = window.scrollY
    for (const island of islands.values()) {
      if (!island.slot || island.status === 'failed') continue
      const top = island.page.top - scroll
      if (top < height * (1 + TARGET_BAND) && top + island.page.height > -height * TARGET_BAND) return true
    }
    return false
  }
  let cancelReserve: (() => void) | null = null
  /**
   * Allocates the product target in an idle period, so the allocation is over before the first frame that draws a
   * world. A draw that comes first allocates it when drawWorld binds the target.
   */
  const reserveTarget = () => {
    if (targetLive || cancelReserve) return
    cancelReserve = whenIdle(() => {
      cancelReserve = null
      if (disposed || failed || lost || targetLive || !storageWanted()) return
      renderer.initRenderTarget(target)
      targetLive = true
    }, RESERVE_TIMEOUT)
  }
  /**
   * Frees `island`'s shadow map (IslandScene.release). Clearing `shadowed` makes the island's next frame draw it
   * again before its scene, as its first frame did. A home scene moves only in a frame that is stirred or busy, so
   * the redrawn map equals the freed one.
   */
  const dropShadowMaps = (island: Island) => {
    if (!island.mapped || !island.scene) return
    island.mapped = false
    island.shadowed = false
    island.scene.release?.()
  }
  /**
   * Frees the product target's storage (about 63 bytes per device pixel) and the loaded scenes' shadow maps. It runs
   * once the loop is idle with no journey open and no slot within TARGET_BAND, and when the canvas loses its box. No
   * pass samples the target before the next scene pass draws into it, and three allocates it again when drawWorld
   * binds it.
   */
  const releaseStorage = () => {
    cancelReserve?.()
    cancelReserve = null
    if (targetLive) {
      target.dispose()
      targetLive = false
    }
    for (const island of islands.values()) dropShadowMaps(island)
  }

  /** The time of the last scroll event, and the timer that runs pump once the scroll has rested. */
  let lastScroll = performance.now()
  let restTimer = 0
  /** Pixels between `island`'s slot and the viewport at `scroll`, 0 while any of the slot is inside. */
  const awayFrom = (island: Island, scroll: number) => {
    const top = island.page.top - scroll
    return Math.max(0, top - height, -(top + island.page.height))
  }
  /**
   * Starts the next scene's build, unless one is building. Builds that overlap share the shader compiler, so each
   * of them would finish later than it would alone. On the home page the next scene is the idle one nearest the
   * viewport. It starts at once within LOAD_MARGIN, and within PREPARE_MARGIN only while the page rests. Under an
   * open journey it is the next role's, then the previous role's, while the page rests, so a switch finds its world
   * built.
   */
  const pump = () => {
    // A build would stall a flight's frames. The flight's end pumps again.
    if (disposed || failed || lost || hidden || flight || coveredBySketchbook() || !compiled) return
    for (const island of islands.values()) if (island.status === 'loading') return
    const ahead = performance.now() - lastScroll >= REST_MS && !savesData()
    if (journey) {
      if (!ahead || !journey.ready) return
      const at = entries.findIndex((entry) => entry.story.id === journey?.id)
      for (const entry of [entries[at + 1], entries[at - 1]]) {
        const island = entry && islands.get(entry.story.id)
        if (island?.status === 'idle') { loadScene(island, true); return }
      }
      return
    }
    const scroll = window.scrollY
    let next: Island | null = null
    let away = Infinity
    for (const island of islands.values()) {
      if (island.status !== 'idle' || !island.slot) continue
      const distance = awayFrom(island, scroll)
      if (distance < away) { next = island; away = distance }
    }
    if (next && away <= height * LOAD_MARGIN) loadScene(next)
    else if (next && ahead && away <= height * PREPARE_MARGIN) loadScene(next, true)
    // With every world in reach prepared, the resting page builds the project chapters' environment map, which no
    // role world uses. A chapter that boots later finds it ready.
    else if (ahead) void warmEnvironment()
  }
  const pumpAtRest = () => {
    window.clearTimeout(restTimer)
    restTimer = window.setTimeout(pump, REST_MS + 10)
  }

  /** The journey whose neighbours' modules were last requested. */
  let warmedFor = ''
  let cancelWarm: (() => void) | null = null
  /**
   * Requests the next and previous roles' scene modules in an idle period, so a switch finds them in the module
   * map. It builds no scene, which loadScene does when the role opens.
   */
  const warmNeighbours = (id: string) => {
    if (warmedFor === id || savesData()) return
    warmedFor = id
    cancelWarm?.()
    cancelWarm = whenIdle(() => {
      cancelWarm = null
      if (disposed || failed) return
      const at = entries.findIndex((entry) => entry.story.id === id)
      if (at < 0) return
      for (const entry of [entries[at - 1], entries[at + 1]]) {
        if (!entry) continue
        if (islands.get(entry.story.id)?.status === 'idle') entry.story.scene().catch(() => undefined)
      }
    }, WARM_TIMEOUT)
  }

  const frameFor = (island: Island, view: number, aspect: number, framing: (key: string) => number, dt: number, dragYaw: number): IslandFrame => {
    const windows = actWindows(island.entry.story.acts)
    return {
      view,
      parts: smoother(island.parts),
      framing,
      local: island.parts > 0 || island.follows ? (key) => localOf(windows, key, island.told) : () => 0,
      pointer: island.pointer,
      tiltX: island.tiltX,
      tiltY: island.tiltY,
      dragYaw,
      hover: island.hover,
      aspect,
      narrow,
      dt,
    }
  }

  /** Projects a world point to viewport CSS px through `rect`, with its camera depth. Null behind the near plane. */
  const toView = (camera: THREE.PerspectiveCamera, point: THREE.Vector3 | null, rect: Rect) => {
    if (!point) return null
    project.copy(point).applyMatrix4(camera.matrixWorldInverse)
    const depth = -project.z
    if (depth <= camera.near) return null
    project.applyMatrix4(camera.projectionMatrix)
    return { x: rect.left + (project.x * 0.5 + 0.5) * rect.width, y: rect.top + (0.5 - project.y * 0.5) * rect.height, depth }
  }

  const reportFrame = (island: Island, out: IslandOutput, rect: Rect, progress: number) => {
    if (!journey?.page) return
    const camera = island.scene!.camera
    const anchors = new Map<string, { x: number; y: number } | null>()
    out.anchors.forEach((point, key) => {
      const at = toView(camera, point, rect)
      anchors.set(key, at && { x: at.x, y: at.y })
    })
    const panels: CardShot[] = out.panels.map((panel) => {
      if (panel.opacity <= 0) return HIDDEN_SHOT
      const anchor = toView(camera, labelAt.copy(panel.center).addScaledVector(panel.up, -panel.halfH * LABEL_DROP), rect)
      let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity, depth = Infinity
      let whole = true
      for (const corner of panel.corners) {
        const at = toView(camera, corner, rect)
        if (!at) { whole = false; break }
        left = Math.min(left, at.x)
        right = Math.max(right, at.x)
        top = Math.min(top, at.y)
        bottom = Math.max(bottom, at.y)
        depth = Math.min(depth, at.depth)
      }
      return {
        anchor: anchor && { x: anchor.x, y: anchor.y },
        rect: whole ? { left, top, right, bottom } : null,
        depth: whole ? depth : Infinity,
        develop: panel.develop,
        opacity: panel.opacity,
      }
    })
    let floor = 0
    for (const point of out.bounds) {
      const at = toView(camera, point, rect)
      if (at) floor = Math.max(floor, Math.min(height, at.y))
    }
    journey.page.onFrame({ progress, anchors, panels, floor })
  }

  /** Whether the last frame drew anything, so a frame with nothing to draw knows the canvas is already clear. */
  let drewLast = true
  /** The canvas is visible. It is hidden only while its last presented frame is the clear. */
  let shown = false
  let worldDrawn = false
  let dragYaw = 0
  let dragGoal = 0
  let drag: { id: number; x: number; start: number } | null = null

  /**
   * Draws `island`'s world into `rect` (viewport CSS px) through the glyph composite: the scene into the
   * rectangle's place in the full-size product target, then the composite into the same rectangle on the canvas.
   * The rectangle is rounded to device pixels once, so the composite reads the product pixel for pixel. `decode` and
   * `gather` form the world from glyphs (1 and 1 resolved), and `base` is the opacity of the black base under it.
   * `place` and `view` say where in the viewport the world stands, which the decode's scan crosses.
   */
  const drawWorld = (island: Island, rect: Rect, o: { decode: number; gather: number; base: number; place: Rect; view: number }) => {
    const scene = island.scene
    if (!scene) return
    const story = island.entry.story
    cu.uTint.value.set(...(story.look?.tint ?? linearOf(island.entry.facts.accent)))
    const region = regionAt(o.view, narrow)
    const across = (region.w * o.place.width) / width
    const up = (region.h * o.place.height) / height
    cu.uScan.value.set((o.place.left + region.x * o.place.width) / width - across / 2, 1 - (o.place.top + region.y * o.place.height) / height - up / 2, across, up)
    cu.uDecode.value = o.decode
    cu.uGather.value = o.gather
    cu.uEdge.value.set(0, 0, o.base)
    // Device pixels, with y from the bottom as GL counts it.
    const px = renderer.getPixelRatio()
    const x = Math.round(rect.left * px)
    const y = Math.round((height - rect.top - rect.height) * px)
    const w = Math.max(1, Math.round(rect.width * px))
    const h = Math.max(1, Math.round(rect.height * px))
    target.viewport.set(x, y, w, h)
    target.scissor.set(x, y, w, h)
    target.scissorTest = true
    const passStart = island.mapped ? 0 : performance.now()
    renderer.setRenderTarget(target)
    targetLive = true
    island.mapped = true
    renderer.setClearColor(0x000000, 0)
    renderer.clear(true, true, false)
    // The composite samples the product's mipmaps only while decoding, so a resolved world skips generating them.
    // The flag is back on outside this render, so the storage three allocates after a resize keeps its mip levels.
    target.texture.generateMipmaps = o.decode < 1
    current = island
    renderer.render(scene.scene, scene.camera)
    current = null
    target.texture.generateMipmaps = true
    target.viewport.set(0, 0, buffer.x, buffer.y)
    target.scissorTest = false
    renderer.setRenderTarget(null)
    // three takes the canvas viewport in CSS px and multiplies by the pixel ratio itself.
    renderer.setViewport(x / px, y / px, w / px, h / px)
    renderer.setScissor(x / px, y / px, w / px, h / px)
    renderer.setScissorTest(true)
    renderer.render(composite.scene, composite.camera)
    renderer.setScissorTest(false)
    if (passStart) timed(`roles:${story.id}:cold-pass`, passStart)
    if (!worldDrawn) {
      worldDrawn = true
      timed('roles:first-draw', bootStart)
    }
  }

  const draw = (now: number) => {
    raf = 0
    if (disposed || failed || lost || hidden || document.hidden || coveredBySketchbook() || !compiled) return
    // The rows scroll with the page at the display's rate and the canvas does not, so a home frame that follows the
    // scroll draws at once. A world drawn one display frame late sits a frame of scroll away from its row.
    // A GPU that cannot draw on every display frame falls back to the capped rate (createFollowGate).
    const holds = keepsUp(now, now - lastFrame, followedLast)
    lastFrame = now
    // A flight, its parts, and the cover's fade also draw at the display's rate.
    const covering = journey && journey.phase !== 'land' ? 1 : 0
    const follows = ((scrolled && !journey) || !!flight || settling || cover !== covering) && holds
    followedLast = false
    if (lastPaint && !follows && now - lastPaint < frameInterval - FRAME_SLACK) { raf = requestAnimationFrame(draw); return }
    followedLast = follows
    scrolled = false
    const dt = lastPaint ? Math.min(0.1, (now - lastPaint) / 1000) : 1 / 60
    lastPaint = now
    let moving = false
    renderer.setScissorTest(false)
    renderer.setRenderTarget(null)
    renderer.setViewport(0, 0, width, height)
    // A home frame with nothing on screen leaves an already clear canvas alone.
    if (journey || drewLast) renderer.clear(true, true, true)
    let drew = !!journey

    for (const island of islands.values()) {
      const nextX = approach(island.tiltX, island.goalX, dt, EASE.tilt)
      const nextY = approach(island.tiltY, island.goalY, dt, EASE.tilt)
      const nextHover = approach(island.hover, island.pointer.inside ? 1 : 0, dt, EASE.hover)
      island.stirred = nextX !== island.tiltX || nextY !== island.tiltY || nextHover !== island.hover
      if (island.stirred) moving = true
      island.tiltX = nextX
      island.tiltY = nextY
      island.hover = nextHover
    }
    const nextDrag = approach(dragYaw, dragGoal, dt, EASE.drag)
    if (nextDrag !== dragYaw) moving = true
    dragYaw = nextDrag

    const step = Math.min(dt, FLIGHT_STEP) * 1000
    if (cover !== covering) {
      const change = step / (covering ? FADE_MS : FLIGHT_MS - RETURN_MS)
      cover = covering ? Math.min(1, cover + change) : Math.max(0, cover - change)
      moving = true
    }
    if (flight) {
      flight.t = Math.min(1, flight.t + step / FLIGHT_MS)
      moving = true
      // A finished flight waits for the page's change. A landed world goes back to its row in this same frame.
      if (flight.t >= 1 && journey?.phase === 'open') {
        flight = null
        pumpAtRest()
      } else if (flight.t >= 1 && journey?.phase === 'land') {
        const landed = islands.get(journey.id)
        if (landed) landed.formed = true
        journey = null
        flight = null
        pumpAtRest()
      }
    }
    // The parts ease to the arrangement of the page the world is bound for while it is glyphs. A world left mid-story
    // by a switch first returns to its row's arrangement, so its parts never change stories.
    settling = false
    for (const island of islands.values()) {
      const opened = (journey?.phase === 'launch' || journey?.phase === 'open') && journey.id === island.entry.story.id
      if (!opened) island.follows = false
      else if (island.parts === 0) island.follows = true
      const goal = opened && island.follows ? 1 : 0
      const waits = flight && journey?.id === island.entry.story.id && flight.t < CLOUD.from
      if (island.parts === goal || waits) continue
      const change = step / (FLIGHT_MS * (CLOUD.to - CLOUD.from))
      island.parts = goal ? Math.min(1, island.parts + change) : Math.max(0, island.parts - change)
      island.stirred = true
      settling = true
      moving = true
    }
    const homeLaidOut = !journey || journey.phase === 'launch' || journey.phase === 'land'

    // The rows: every visible slot's world in its own rectangle, forming from glyphs the first time it shows. They
    // draw whenever the home page is laid out, under the cover while a journey opens or closes.
    if (homeLaidOut) {
      let unbuilt = false
      for (const island of islands.values()) {
        if (!island.slot || island.status === 'failed' || (flight && island.entry.story.id === journey?.id)) continue
        const rect = viewRect(island)
        if (!onScreen(rect, LOAD_MARGIN)) continue
        if (island.status === 'idle') unbuilt = true
        if (island.status !== 'ready' || !island.scene || !onScreen(rect)) continue
        if (!island.formed && island.formStart < 0) island.formStart = now
        const out = island.scene.update(frameFor(island, 0, rect.width / Math.max(1, rect.height), () => 0, dt, 0))
        if (out.busy) moving = true
        let decode = 1
        let gather = 1
        if (island.formStart >= 0) {
          const f = (now - island.formStart) / FORM_MS
          gather = smoother(ramp(f, 0, 0.6))
          decode = smoother(ramp(f, 0.2, 0.95))
          if (f >= 1) {
            island.formStart = -1
            island.formed = true
          } else moving = true
        }
        if (!drew) renderer.clear(true, true, true)
        drew = true
        renderer.shadowMap.needsUpdate = !island.shadowed || island.stirred || out.busy
        island.shadowed = true
        drawWorld(island, rect, { decode, gather, base: 0, place: rect, view: 0 })
      }
      if (unbuilt) pump()
    }

    const open = journey ? islands.get(journey.id) ?? null : null
    // The cover stands in for the journey's black base until the world that brings its own has arrived. A role
    // whose world failed shows the static page, which has no base.
    const based = !!journey && !flight && cover === 1 && open?.status === 'ready'
    // The first frame that draws a row also draws the cover, clear, so no flight starts by building its pipeline.
    if ((cover > 0 && !based && open?.status !== 'failed') || (drew && !coverDrawn)) {
      coverDrawn = true
      if (!drew) renderer.clear(true, true, true)
      drew = true
      if (cover === 1) {
        // Nothing shows through a full cover, so a clear replaces the blended quad.
        renderer.setClearColor(0x000000, 1)
        renderer.clear(true, false, false)
        renderer.setClearColor(0x000000, 0)
      }
      coverMaterial.opacity = smoother(cover)
      // The rows' draws leave the viewport on their own rectangles.
      renderer.setViewport(0, 0, width, height)
      if (cover < 1) renderer.render(coverScene, composite.camera)
    }
    if (journey && open && (journey.phase !== 'launch' || flight)) {
      // The journey: progress from the track's scroll, glided.
      if (journey.phase === 'open') journey.fraction = fractionNow()
      const { fraction } = journey
      journey.glide = glideToward(journey.glide, fraction, dt)
      if (journey.glide.value !== fraction || journey.glide.velocity !== 0) moving = true
      const p = journey.glide.value
      const windows = actWindows(open.entry.story.acts)
      const framing = (key: string) => localOf(windows, key, p)
      if (open.follows) open.told = p
      // In flight, the rectangle and the view share one ease, so the world's place on the screen, its camera, and
      // its parts arrive together. The rectangle only places the world. It draws over the whole canvas, so a world
      // larger than its rectangle is never cropped by it.
      const full: Rect = { left: 0, top: 0, width, height }
      let rect = full
      let view = 1
      if (flight) {
        const e = travel(flight.t)
        view = flight.closing ? 1 - e : e
        if (homeLaidOut) {
          flight.slot = viewRect(open)
          if (flight.slip) {
            const { rect: slip, view: from } = flight.slip
            const k = view / Math.max(1e-3, from)
            flight.slot.left += slip.left * k
            flight.slot.top += slip.top * k
            flight.slot.width += slip.width * k
            flight.slot.height += slip.height * k
          }
        }
        const { slot } = flight
        rect = {
          left: slot.left * (1 - view),
          top: slot.top * (1 - view),
          width: slot.width + (width - slot.width) * view,
          height: slot.height + (height - slot.height) * view,
        }
      }
      let decode = 1
      let gather = 1
      if (flight) {
        decode = 1 - ramp(flight.t, 0, CLOUD.out) + ramp(flight.t, CLOUD.in, 1)
        gather = 1 - (1 - CLOUD_GATHER) * Math.sin(Math.PI * flight.t) ** 2
      }
      if (glyph) {
        const g = (now - glyph.start) / (glyph.kind === 'form' ? FORM_MS : LEAVE_MS)
        if (glyph.kind === 'form') {
          gather = Math.min(gather, smoother(ramp(g, 0, 0.6)))
          decode = Math.min(decode, smoother(ramp(g, 0.2, 0.95)))
        } else {
          decode = 1 - smoother(ramp(g, 0, 0.5))
          gather = 1 - smoother(ramp(g, 0.35, 1))
        }
        // A leave holds its last state until the swap replaces it. A formation ends.
        if (g < 1) moving = true
        else if (glyph.kind === 'form') glyph = null
      }
      if (open.status === 'idle') loadScene(open)
      const scene = open.scene
      if (scene && open.status === 'ready') {
        const out = scene.update(frameFor(open, view, rect.width / rect.height, framing, dt, dragYaw * view))
        if (out.busy) moving = true
        drew = true
        if (flight) {
          const { camera } = scene
          placement.makeScale(rect.width / width, rect.height / height, 1)
          placement.setPosition((2 * rect.left + rect.width) / width - 1, 1 - (2 * rect.top + rect.height) / height, 0)
          camera.projectionMatrix.premultiply(placement)
          camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
        }
        renderer.shadowMap.needsUpdate = true
        open.shadowed = false
        drawWorld(open, full, { decode, gather, base: based ? 1 : 0, place: rect, view })
        if (!homeLaidOut) reportFrame(open, out, full, p)
        if (journey.phase === 'open' && !journey.ready && out.ready) {
          journey.ready = true
          journey.page?.onReady()
          pumpAtRest()
        }
        // A world that failed never draws. Its journey shows the static page, so the loop has nothing to wait for.
      } else if (open.status !== 'failed') moving = true
    }
    // The canvas shows in the frame that draws on it. It hides one frame after the frame that cleared it, so the
    // clear is presented first and the canvas is never hidden with a picture. While hidden it is one full-viewport
    // layer fewer for the compositor to blend over the page.
    if (drew !== shown) {
      if (drew || !drewLast) {
        shown = drew
        canvas.style.visibility = drew ? 'visible' : 'hidden'
      } else moving = true
    }
    drewLast = drew
    if (storageWanted()) reserveTarget()
    else if (!moving) releaseStorage()
    // A resting page also frees the shadow maps of worlds more than a viewport away, about 12 MB each on wide screens.
    if (!moving && !journey) {
      for (const island of islands.values()) if (island.mapped && awayFrom(island, window.scrollY) > height) dropShadowMaps(island)
    }
    if (journey?.ready && !moving) warmNeighbours(journey.id)
    if (moving) raf = requestAnimationFrame(draw)
    else lastPaint = 0
  }

  // The composite's programs link in parallel before the first frame, as in the chapters' canvases.
  renderer.compile(composite.scene, composite.camera)
  renderer.compile(coverScene, composite.camera)
  const linksReady = linkGate(renderer)
  let polls = 0
  let warming = 0
  const awaitLinks = () => {
    warming = 0
    if (disposed || failed) return
    if (++polls < LINK_POLLS && !linksReady()) {
      warming = requestAnimationFrame(awaitLinks)
      return
    }
    compiled = true
    timed('roles:programs', bootStart)
    start()
    pump()
    pumpAtRest()
  }
  warming = requestAnimationFrame(awaitLinks)

  // Home pointers: each slot tilts and lights its own island.
  const attachSlot = (island: Island) => {
    island.detach?.()
    island.detach = null
    const slot = island.slot
    if (!slot) return
    const move = (event: PointerEvent) => {
      const rect = slot.getBoundingClientRect()
      island.pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1
      island.pointer.y = -(((event.clientY - rect.top) / rect.height) * 2 - 1)
      island.pointer.inside = event.pointerType === 'mouse'
      island.goalX = island.pointer.inside ? island.pointer.x : 0
      island.goalY = island.pointer.inside ? -island.pointer.y : 0
      start()
    }
    const leave = () => {
      island.pointer.inside = false
      island.goalX = 0
      island.goalY = 0
      start()
    }
    slot.addEventListener('pointermove', move, { passive: true })
    slot.addEventListener('pointerleave', leave)
    island.detach = () => {
      slot.removeEventListener('pointermove', move)
      slot.removeEventListener('pointerleave', leave)
    }
  }

  // Journey pointers, on the journey's stage element.
  let detachJourney: (() => void) | null = null
  const attachJourney = (island: Island, stage: HTMLElement) => {
    detachJourney?.()
    const toNdc = (event: PointerEvent) => ({ x: (event.clientX / width) * 2 - 1, y: -((event.clientY / height) * 2 - 1) })
    const move = (event: PointerEvent) => {
      if (drag && event.pointerId === drag.id) dragGoal = dragYawAt(drag.start, event.clientX - drag.x)
      if (event.pointerType === 'mouse') {
        const ndc = toNdc(event)
        island.pointer.x = ndc.x
        island.pointer.y = ndc.y
        island.pointer.inside = true
        island.goalX = ndc.x
        island.goalY = -ndc.y
      }
      start()
    }
    const down = (event: PointerEvent) => {
      if (event.button !== 0 || (event.target as Element | null)?.closest('a, button')) return
      if (island.scene?.press?.(toNdc(event))) { start(); return }
      drag = { id: event.pointerId, x: event.clientX, start: dragGoal }
      stage.setPointerCapture?.(event.pointerId)
    }
    const release = (event: PointerEvent) => {
      if (!drag || event.pointerId !== drag.id) return
      drag = null
      dragGoal = 0
      start()
    }
    const leave = () => {
      island.pointer.inside = false
      island.goalX = 0
      island.goalY = 0
      start()
    }
    stage.addEventListener('pointermove', move, { passive: true })
    stage.addEventListener('pointerdown', down)
    stage.addEventListener('pointerup', release)
    stage.addEventListener('pointercancel', release)
    stage.addEventListener('pointerleave', leave)
    detachJourney = () => {
      stage.removeEventListener('pointermove', move)
      stage.removeEventListener('pointerdown', down)
      stage.removeEventListener('pointerup', release)
      stage.removeEventListener('pointercancel', release)
      stage.removeEventListener('pointerleave', leave)
      detachJourney = null
    }
  }

  const onScroll = () => {
    scrolled = true
    lastScroll = performance.now()
    pumpAtRest()
    start()
  }
  const onResize = () => measure()
  const stopWatchingCover = onSketchbookCover(covered => {
    if (!covered) { start(); pumpAtRest() }
  })
  const onVisibility = () => { lastPaint = 0; if (!document.hidden) start() }
  const onLost = (event: Event) => {
    if (disposed) return
    event.preventDefault()
    lost = true
    fail('the WebGL context was lost')
  }
  window.addEventListener('scroll', onScroll, { passive: true })
  window.addEventListener('resize', onResize, { passive: true })
  document.addEventListener('visibilitychange', onVisibility)
  canvas.addEventListener('webglcontextlost', onLost)
  // A project's journey hides the Journey section, and the fixed canvas then has no box. The observer reports both
  // that change and the return.
  const boxObserver = new ResizeObserver(() => {
    const next = canvas.clientWidth === 0
    if (next === hidden) return
    hidden = next
    if (hidden) {
      cancelAnimationFrame(raf)
      raf = 0
      lastPaint = 0
      releaseStorage()
    } else {
      measure()
      start()
    }
  })
  boxObserver.observe(canvas)
  measure()
  timed('roles:stage', bootStart)

  return {
    setSlot(id, el) {
      const island = islands.get(id)
      if (!island || island.slot === el) return
      island.slot = el
      attachSlot(island)
      measureSlot(island)
      start()
      pumpAtRest()
    },
    measure,
    launch(id, flies) {
      const island = islands.get(id)
      if (!island || !compiled) return FADE_MS
      flies &&= island.status === 'ready' && !!island.slot
      journey = { id, phase: 'launch', page: null, trackTop: 0, trackHeight: 1, fraction: 0, glide: { value: 0, velocity: 0 }, ready: false }
      glyph = null
      flight = flies ? { closing: false, t: 0, slot: viewRect(island), slip: null } : null
      island.formStart = -1
      start()
      return flies ? DEPART_MS : FADE_MS
    },
    openJourney(id, options) {
      const island = islands.get(id)
      if (!island) return
      const launched = journey?.id === id && journey.phase === 'launch'
      journey = { id, phase: 'open', page: options, trackTop: 0, trackHeight: 1, fraction: 0, glide: { value: 0, velocity: 0 }, ready: false }
      if (!launched) {
        flight = null
        cover = 1
      }
      glyph = flight ? null : { kind: 'form', start: performance.now() }
      // A world that forms in place forms in the story's arrangement.
      if (!flight) {
        island.parts = 1
        island.follows = true
      }
      island.pointer.inside = false
      island.goalX = 0
      island.goalY = 0
      attachJourney(island, options.stage)
      measure()
      // The glide starts where the page is, so a journey entered at its end does not sweep through every act.
      journey.fraction = fractionNow()
      journey.glide = { value: journey.fraction, velocity: 0 }
    },
    dissolve() {
      if (!journey) return
      glyph = { kind: 'leave', start: performance.now() }
      start()
    },
    returnHome(to) {
      detachJourney?.()
      drag = null
      dragGoal = 0
      const island = journey ? islands.get(journey.id) : null
      if (!journey || !island) return RETURN_MS
      journey.phase = 'close'
      island.pointer.inside = false
      island.goalX = 0
      island.goalY = 0
      flight = to && island.status === 'ready' ? { closing: true, t: 0, slot: to, slip: null } : null
      start()
      return RETURN_MS
    },
    closeJourney() {
      if (!journey) return
      const island = islands.get(journey.id)
      for (const each of islands.values()) measureSlot(each)
      if (flight && island) {
        journey.phase = 'land'
        const at = viewRect(island)
        const { slot } = flight
        flight.slip = {
          rect: { left: slot.left - at.left, top: slot.top - at.top, width: slot.width - at.width, height: slot.height - at.height },
          view: 1 - travel(flight.t),
        }
      } else {
        // The row was off screen, so its world forms there when it next shows.
        if (island) {
          island.formed = false
          island.formStart = -1
          island.parts = 0
        }
        journey = null
        glyph = null
      }
      lastPaint = 0
      start()
      pumpAtRest()
    },
    command(name, value) {
      const island = journey ? islands.get(journey.id) : null
      island?.scene?.command?.(name, value)
      start()
    },
    dispose() {
      disposed = true
      requests.abort()
      cancelAnimationFrame(raf)
      cancelAnimationFrame(warming)
      cancelReserve?.()
      cancelWarm?.()
      window.clearTimeout(restTimer)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onResize)
      document.removeEventListener('visibilitychange', onVisibility)
      canvas.removeEventListener('webglcontextlost', onLost)
      stopWatchingCover()
      boxObserver.disconnect()
      detachJourney?.()
      // A world's dispose deletes its programs, so the pending links settle first.
      if (!lost) settleLinks(renderer)
      for (const island of islands.values()) {
        island.detach?.()
        island.scene?.dispose()
      }
      for (const { texture } of textures.values()) texture.dispose()
      composite.dispose()
      coverQuad.geometry.dispose()
      coverMaterial.dispose()
      glyphs.dispose()
      target.dispose()
      compileTarget.dispose()
      renderer.dispose()
      if (!lost) renderer.forceContextLoss()
      canvas.remove()
    },
  }
}
