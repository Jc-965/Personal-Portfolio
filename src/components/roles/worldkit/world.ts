/**
 * Assembles a role world: its scene, camera, studio light, print atlas, and rig, and the IslandScene the stage
 * drives. A world module builds its objects with these helpers and passes `finish` one function that poses its
 * moving parts for a frame. Everything a helper creates is disposed with the world.
 *
 * The journey clock a world's update receives is the act's index plus its progress: 0 at the journey's start, 1 as
 * the second act begins, and the number of acts at the end. Every moving part should be a function of that clock,
 * the pointer, or a choice, so the world is still whenever the visitor is.
 */
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { createInk, type Ink, type InkOptions } from './ink'
import { createRig, type Knot, type Posed, type Shot } from './rig'
import { NO_SHADOW_LAYER, createStudio, type Studio, type StudioLook, type Surface } from './studio'
import { createAtlas, type Atlas } from './text'
import type { IslandContext, IslandFrame, IslandOutput, IslandPanel, IslandScene } from '../types'

export interface WorldOptions {
  look: StudioLook
  /** The row's shot, and the journey's shots on the journey clock. */
  home: Shot
  knots: readonly Knot[]
  /** The camera's vertical field of view in degrees, 30 by default. */
  fov?: number
  /** The print atlas's size in canvas pixels, 1024 square by default. */
  atlas?: readonly [number, number]
}

/** What a world's update may set for a frame. */
export interface WorldFrame {
  frame: IslandFrame
  /** The journey clock: 0 on a home frame. */
  clock: number
  /** Progress through one act, 0 before it and 1 after it. */
  act(key: string): number
  /** The camera's pose for this frame. */
  posed: Posed
  /** Set to keep the loop drawing while something a press or a choice started is still settling. */
  busy: boolean
  /** Set false while something the pose shows is still loading. */
  ready: boolean
}

export interface World {
  ctx: IslandContext
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  studio: Studio
  atlas: Atlas
  /** Registers something to dispose with the world, and returns it. */
  keep<T extends { dispose(): void }>(thing: T): T
  /** A surface material, shared between calls with the same description. */
  surface(surface: Surface): THREE.ShaderMaterial
  /** A box with rounded edges, its geometry kept. `radius` defaults to a small bevel that catches the lamp. */
  box(width: number, height: number, depth: number, material: THREE.Material, radius?: number): THREE.Mesh
  /** A cylinder along y, its geometry kept. */
  cylinder(top: number, bottom: number, height: number, material: THREE.Material, segments?: number): THREE.Mesh
  /** A mesh of a kept geometry. */
  mesh(geometry: THREE.BufferGeometry, material: THREE.Material): THREE.Mesh
  /** An instanced mesh with per-instance colours, kept, which the shadow pass never culls. */
  instances(geometry: THREE.BufferGeometry, material: THREE.Material, count: number): THREE.InstancedMesh
  /** An ink added to the scene. */
  ink(options: InkOptions): Ink
  /** Takes an object and its children out of the shadow pass, and returns it. */
  bare<T extends THREE.Object3D>(object: T): T
  /** World points for the journey's callout leaders, by anchor key. */
  anchors: Map<string, THREE.Vector3 | null>
  /** The labelled panels, in the story's panel order. */
  panels: IslandPanel[]
  /** A panel for a rectangle centred on `centre`, facing along `right` cross `up`. Its opacity starts at 0. */
  panel(centre: THREE.Vector3, right: THREE.Vector3, up: THREE.Vector3, halfW: number, halfH: number): IslandPanel
  /** Builds the IslandScene. `update` poses the world's moving parts for a frame. */
  finish(update: (state: WorldFrame) => void, handlers?: { press?: IslandScene['press']; command?: IslandScene['command'] }): IslandScene
}

/** Creates the shell of a role world. See the module comment for how a world module uses it. */
export function createWorld(ctx: IslandContext, options: WorldOptions): World {
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(options.fov ?? 30, 4 / 3, 0.1, 60)
  camera.layers.enable(NO_SHADOW_LAYER)
  const narrow = typeof window !== 'undefined' && window.innerWidth < 768
  const studio = createStudio(options.look, narrow ? 1024 : 2048)
  scene.add(studio.warmups)
  scene.onBeforeRender = (renderer, drawn, through) => studio.shadows(renderer, drawn as THREE.Scene, through)
  const rig = createRig(camera, options.home, options.knots)
  const kept: { dispose(): void }[] = [studio]
  const keep = <T extends { dispose(): void }>(thing: T) => {
    kept.push(thing)
    return thing
  }
  const atlas = keep(createAtlas(options.atlas?.[0] ?? 1024, options.atlas?.[1] ?? 1024, ctx.invalidate))
  const surfaces = new Map<string, THREE.ShaderMaterial>()
  const acts = ctx.story.acts.map((act) => act.key)
  const anchors = new Map<string, THREE.Vector3 | null>()
  const panels: IslandPanel[] = []
  const bounds: IslandOutput['bounds'] = []
  const output: IslandOutput = { anchors, panels, bounds, focusY: 0.5, busy: false, ready: true }
  const still = () => 0
  const focused = new THREE.Vector4(NaN, 0, 0, 0)
  let disposed = false

  const world: World = {
    ctx,
    scene,
    camera,
    studio,
    atlas,
    keep,
    surface(surface) {
      // Two prints on one atlas differ only by their geometry's uv, so they share a material as well.
      const key = JSON.stringify({ ...surface, map: surface.map?.uuid })
      let material = surfaces.get(key)
      if (!material) {
        material = studio.surface(surface)
        surfaces.set(key, material)
      }
      return material
    },
    box(width, height, depth, material, radius) {
      const r = Math.min(radius ?? Math.min(width, height, depth) * 0.08, Math.min(width, height, depth) / 2 - 1e-4)
      return new THREE.Mesh(keep(new RoundedBoxGeometry(width, height, depth, 3, r)), material)
    },
    cylinder(top, bottom, height, material, segments = 32) {
      return new THREE.Mesh(keep(new THREE.CylinderGeometry(top, bottom, height, segments)), material)
    },
    mesh(geometry, material) {
      return new THREE.Mesh(keep(geometry), material)
    },
    instances(geometry, material, count) {
      const mesh = keep(new THREE.InstancedMesh(keep(geometry), material, count))
      // Every instance carries a colour, so all instanced meshes share one program.
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(count * 3).fill(1), 3)
      mesh.frustumCulled = false
      return mesh
    },
    ink(inkOptions) {
      const ink = keep(createInk(inkOptions))
      scene.add(ink.mesh)
      return ink
    },
    bare(object) {
      object.traverse((child) => child.layers.set(NO_SHADOW_LAYER))
      return object
    },
    anchors,
    panels,
    panel(centre, right, up, halfW, halfH) {
      const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => centre.clone().addScaledVector(right, x * halfW).addScaledVector(up, y * halfH))
      return { center: centre.clone(), up: up.clone(), halfH, corners, develop: 1, opacity: 0 }
    },
    finish(update, handlers = {}) {
      // The print paints over the next frames and uploads when it is whole, before the stage shows the world.
      const prepared = atlas.settle().then(() => {
        if (!disposed) ctx.renderer.initTexture(atlas.texture)
      })
      const state: WorldFrame = { frame: null as unknown as IslandFrame, clock: 0, act: still, posed: null as unknown as Posed, busy: false, ready: true }
      return {
        scene,
        camera,
        update(frame) {
          let clock = 0
          if (frame.mode === 'journey') for (const key of acts) clock += frame.local(key)
          const posed = rig.pose(frame, clock)
          // The lamp's pool and the shadow map follow the subject. They move only when the shot does, so a frame
          // that only scrolled the page keeps the shadow map it has.
          if (focused.x !== posed.target.x || focused.y !== posed.target.y || focused.z !== posed.target.z || focused.w !== posed.pool) {
            focused.set(posed.target.x, posed.target.y, posed.target.z, posed.pool)
            studio.focus(posed.target, posed.pool)
          }
          state.frame = frame
          state.clock = clock
          state.act = frame.mode === 'journey' ? frame.local : still
          state.posed = posed
          state.busy = false
          state.ready = true
          update(state)
          bounds[0] = posed.floor
          output.busy = state.busy
          output.ready = state.ready
          return output
        },
        press: handlers.press,
        command: handlers.command,
        prepared,
        release: () => studio.release(),
        dispose() {
          disposed = true
          for (const thing of kept) thing.dispose()
        },
      }
    },
  }
  return world
}
