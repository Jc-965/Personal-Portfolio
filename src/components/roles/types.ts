/**
 * The contract between the Journey section's engine (RolesSection, RolesStage) and one role: its story (copy, acts,
 * poster) and its scene module, which poses the role's 3D world for a frame. The engine owns the rows, the journey
 * view, the renderer, the glyph composite, and the copy. A scene owns only its world.
 */
import type * as THREE from 'three'

export interface RoleCallout {
  text: string
  /** Key of a point the scene returns in IslandOutput.anchors, where the callout's leader lands. */
  anchor: string
}

export interface RoleAct {
  key: string
  /** Viewport-heights of pinned travel. */
  span: number
  /** A small caps line above the act's lines. */
  eyebrow?: string
  lines: string[]
  /** Terminal-style lines that type in through the act. */
  readout?: string[]
  /** Bracket buttons that send `command` with `value` to the scene. The first is the default. */
  choices?: { label: string; command: string; value: string }[]
  callouts: RoleCallout[]
}

export interface RoleStory {
  /** The portfolio.json experience id, also the journey path segment. */
  id: string
  /** The role's acts, at least the arrival and a close. The first act's first line is the journey's title. */
  acts: RoleAct[]
  /** Per act, the local progress at which its finished state rests. The wheel detents sit there. */
  restLocal: number[]
  /** Labels the scene's panels carry, in panel order. */
  panels: string[]
  links: { label: string; href: string }[]
  credit?: string
  /** The linear colour of the glyphs the world forms from and dissolves into. Defaults to the role's accent. */
  look?: { tint?: readonly [number, number, number] }
  /** A still of the island for reduced motion and the WebGL fallback. */
  poster: { src: string; alt: string }
  scene: () => Promise<{ default: IslandFactory }>
}

/** The role's facts from portfolio.json, joined to its story for the rows and the journey copy. */
export interface RoleFacts {
  id: string
  company: string
  role: string
  track: string
  period: string
  location: string
  summary: string
  stack: string[]
  accent: string
}

/** One frame's input to a scene. Lengths are world units unless noted. */
export interface IslandFrame {
  /**
   * How far the camera is from the row to the journey, 0 to 1. 0 is the world in its row and 1 the journey page. It
   * eases between the two as a journey opens from its row or closes into it.
   */
  view: number
  /**
   * How far the world's parts are from the row's arrangement to the story's, 0 to 1. The stage holds it while the
   * camera travels and eases it once the world has landed, so a world flies as the visitor last saw it. A part that
   * differs between the two arrangements is a mix by this amount.
   */
  parts: number
  /** The journey progress the camera frames: 0 to 1 for the act with this key. */
  framing(key: string): number
  /** The story progress the parts show: 0 to 1 for the act with this key. A row that is still settling holds it. */
  local(key: string): number
  /** Pointer over the island's own rectangle in normalised device coordinates, and whether it is inside. */
  pointer: { x: number; y: number; inside: boolean }
  /** Eased pointer tilt, -1 to 1 on each axis, and radians of drag yaw. */
  tiltX: number
  tiltY: number
  dragYaw: number
  /** Eased 0 to 1 while the pointer is over the island on the home page. */
  hover: number
  /** Width over height of the rectangle the island draws into. */
  aspect: number
  narrow: boolean
  /**
   * Seconds since the last drawn frame, at most 0.1, for easing. The frame carries no clock, because a world moves
   * only with the scroll, the pointer, or a choice.
   */
  dt: number
}

/** A labelled panel as the overlay sees it, in world space. */
export interface IslandPanel {
  center: THREE.Vector3
  up: THREE.Vector3
  halfH: number
  corners: THREE.Vector3[]
  develop: number
  opacity: number
}

/**
 * A scene may return the same IslandOutput object, with its Map and vectors, every frame. The stage reads it within
 * the frame that produced it and keeps no reference.
 */
export interface IslandOutput {
  /** World points for callout leaders, by anchor key. */
  anchors: Map<string, THREE.Vector3 | null>
  panels: IslandPanel[]
  /** World points spanning what the island shows. The phone layout starts its copy below the lowest of them. */
  bounds: THREE.Vector3[]
  /** True while motion the pointer, a click, or a choice started is still settling, so the loop keeps drawing. */
  busy: boolean
  /** True once the textures and data the current pose shows are ready. */
  ready: boolean
}

export interface IslandContext {
  renderer: THREE.WebGLRenderer
  /**
   * Loads an sRGB texture, once per source. `ready` turns true once it is uploaded, and `failed` if it cannot load.
   */
  load(src: string): { texture: THREE.Texture; ready: boolean; failed: boolean }
  /** Asks for another frame, for a scene whose state changed outside update. */
  invalidate(): void
  /**
   * Compiles an object built after the factory returned (from an async load) for this scene, without blocking.
   * Resolves once its programs are ready. An object added to the scene before then stalls its first frame.
   */
  compile(object: THREE.Object3D): Promise<void>
  story: RoleStory
}

export interface IslandScene {
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  update(frame: IslandFrame): IslandOutput
  /**
   * Handles a press at a point in the island rectangle's normalised device coordinates. Returns true if the scene
   * used it, in which case the press starts no drag.
   */
  press?(ndc: { x: number; y: number }): boolean
  command?(name: string, value: string): void
  /** Resolves once what the scene prepares after its factory returns (its print) is ready. The stage waits for it. */
  prepared?: Promise<void>
  /**
   * Frees storage the scene can draw again, such as its shadow map. The stage calls it after priming the scene and
   * while the scene is far from the viewport.
   */
  release?(): void
  dispose(): void
}

export type IslandFactory = (ctx: IslandContext) => IslandScene
