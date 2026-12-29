/**
 * Assembles a role world: its scene, camera, studio light, print atlas, and rig, and the IslandScene the stage
 * drives. A world module builds its objects with these helpers and passes `finish` one function that poses its
 * moving parts for a frame. Everything a helper creates is disposed with the world.
 *
 * The journey clock a world's update receives is the act's index plus its progress: 0 at the journey's start, 1 as
 * the second act begins, and the number of acts at the end. Every moving part should be a function of that clock,
 * the pointer, or a choice, so the world is still whenever the visitor is.
 *
 * A world built on a board or a plate that leans back describes it with `createFace`, and places its parts and
 * aims its shots in the face's own coordinates.
 */
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { createInk, type Ink, type InkOptions } from './ink'
import { createRig, type Knot, type Shot } from './rig'
import { NO_SHADOW_LAYER, createStudio, type Studio, type StudioLook, type Surface } from './studio'
import { clamp01 } from './math'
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
  /** The journey clock the parts follow: 0 in a row at rest. */
  clock: number
  /** Progress through one act, 0 before it and 1 after it. */
  act(key: string): number
  /**
   * The same progress with the story wound back by the frame's `parts`, so it runs back to its start as the world
   * settles into its row. It suits a world whose row shows the journey's first frame.
   */
  rewind(key: string): number
  /** Set to keep the loop drawing while something a press or a choice started is still settling. */
  busy: boolean
  /** Set false while something the pose shows is still loading. */
  ready: boolean
}

export interface World {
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
  /** An instanced mesh with per-instance colours, kept and never frustum culled. */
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
  const output: IslandOutput = { anchors, panels, bounds, busy: false, ready: true }
  const focused = new THREE.Vector4(NaN, 0, 0, 0)
  let disposed = false

  const world: World = {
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
      const state: WorldFrame = { frame: null as unknown as IslandFrame, clock: 0, act: () => 0, rewind: () => 0, busy: false, ready: true }
      return {
        scene,
        camera,
        update(frame) {
          let clock = 0
          let shot = 0
          for (const key of acts) {
            clock += frame.local(key)
            shot += frame.framing(key)
          }
          const posed = rig.pose(frame, shot)
          // The lamp's pool and the shadow map follow the subject. They move only when the shot does, so a frame
          // that only scrolled the page keeps the shadow map it has.
          if (focused.x !== posed.target.x || focused.y !== posed.target.y || focused.z !== posed.target.z || focused.w !== posed.pool) {
            focused.set(posed.target.x, posed.target.y, posed.target.z, posed.pool)
            studio.focus(posed.target, posed.pool)
          }
          state.frame = frame
          state.clock = clock
          state.act = frame.local
          state.rewind = frame.parts === 1 ? frame.local : (key) => clamp01(clock * frame.parts - acts.indexOf(key))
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

/**
 * A flat face that leans back from upright, such as a blackboard or a photographic plate. A point on it is u
 * across, v up the face, and w out of it.
 */
export interface Face {
  /** Face coordinates to world space. */
  matrix: THREE.Matrix4
  /** A point on the face in world space. */
  point(u: number, v: number, w?: number): THREE.Vector3
  /** The same point as a tuple, for a shot's `at`. */
  tuple(u: number, v: number, w?: number): [number, number, number]
  /**
   * Adds a group posed on the face to `parent`. `on` places an object at (u, v, w) on the face, adds it to the
   * group, and returns it.
   */
  mount(parent: THREE.Object3D): { group: THREE.Group; on<T extends THREE.Object3D>(object: T, u: number, v: number, w?: number): T }
}

/** A face leaned back `tilt` radians around its v = 0 edge, with its point (0, 0, 0) at `origin` in world space. */
export function createFace(tilt: number, origin: readonly [number, number, number] = [0, 0, 0]): Face {
  const matrix = new THREE.Matrix4().makeRotationX(-tilt).setPosition(origin[0], origin[1], origin[2])
  const point = (u: number, v: number, w = 0) => new THREE.Vector3(u, v, w).applyMatrix4(matrix)
  return {
    matrix,
    point,
    tuple(u, v, w = 0) {
      const p = point(u, v, w)
      return [p.x, p.y, p.z]
    },
    mount(parent) {
      const group = new THREE.Group()
      group.applyMatrix4(matrix)
      parent.add(group)
      const on = <T extends THREE.Object3D>(object: T, u: number, v: number, w = 0) => {
        object.position.set(u, v, w)
        group.add(object)
        return object
      }
      return { group, on }
    },
  }
}
