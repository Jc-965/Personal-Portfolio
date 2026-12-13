/**
 * Strokes: lines and dots with a width in world units, round ends, and a reveal that draws them in order. A
 * blueprint's ink, chalk on slate, and a trail of light are all strokes.
 *
 * Every stroke of one ink is a run of segments in one instanced mesh, so a drawing of a thousand lines is one draw
 * call. Each segment is a screen-facing quad that the fragment shader trims to a capsule. A segment carries the
 * times at which the pen reaches its two ends, and the ink's reveal clock shows the stroke up to the pen.
 */
import * as THREE from 'three'
import { NOISE } from './glsl'
import { linear } from './math'
import { NO_SHADOW_LAYER } from './studio'

export interface InkOptions {
  /** The most segments the ink holds. */
  capacity: number
  /** sRGB hex colour of a stroke with no colour of its own. */
  color: string
  /** Stroke width in world units, and the least it draws at in CSS pixels (1.1 by default). */
  width: number
  minPx?: number
  /** `ink` covers what is behind it. `light` adds to it and glows. */
  blend?: 'ink' | 'light'
  /** How far a stroke breaks up like chalk on stone, 0 to 1, and the grain's cycles per world unit. */
  chalk?: number
  grit?: number
  /** A light stroke's strength, and how far its glow reaches beyond the stroke, in stroke widths. */
  power?: number
  halo?: number
  opacity?: number
}

export interface StrokeOptions {
  /** The reveal-clock times at which the pen starts and ends this stroke. Both 0 by default: always drawn. */
  from?: number
  to?: number
  color?: string
  /** A multiple of the ink's width, and of its opacity. */
  width?: number
  alpha?: number
  closed?: boolean
}

export interface Ink {
  mesh: THREE.Mesh
  /** Appends a polyline and returns its first segment's index. */
  line(points: readonly THREE.Vector3[], options?: StrokeOptions): number
  /** Appends a dot and returns its segment's index. */
  dot(at: THREE.Vector3, options?: StrokeOptions): number
  /** Moves a segment's ends, for a stroke that follows something. */
  move(index: number, a: THREE.Vector3, b: THREE.Vector3): void
  /** Sets a segment's opacity multiple. */
  fade(index: number, alpha: number): void
  /** Sets a segment's colour, sRGB hex. */
  tint(index: number, color: string): void
  /** Sets the reveal clock: every stroke shows up to the point the pen has reached by `time`. */
  reveal(time: number): void
  opacity(value: number): void
  /** The number of segments appended so far. */
  readonly count: number
  dispose(): void
}

const VERTEX = /* glsl */ `
attribute vec3 aA;
attribute vec3 aB;
attribute vec4 aSpan;
attribute vec3 aTint;
uniform vec2 uViewport;
uniform float uWidth;
uniform float uMinPx;
uniform float uHalo;
varying vec2 vAt;
varying vec2 vSize;
varying vec2 vTime;
varying vec3 vTint;
varying vec3 vWorld;
varying float vAlpha;
void main() {
  vec4 wa = modelMatrix * vec4(aA, 1.0);
  vec4 wb = modelMatrix * vec4(aB, 1.0);
  vec4 a = projectionMatrix * viewMatrix * wa;
  vec4 b = projectionMatrix * viewMatrix * wb;
  vTime = aSpan.xy;
  vTint = aTint;
  // A segment that reaches behind the camera is dropped whole.
  if (a.w < 1e-3 || b.w < 1e-3) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec2 view = uViewport * .5;
  vec2 sa = a.xy / a.w * view;
  vec2 sb = b.xy / b.w * view;
  vec2 dir = sb - sa;
  float len = length(dir);
  dir = len > 1e-3 ? dir / len : vec2(1.0, 0.0);
  // The stroke's width in pixels at the segment's depth. Below uMinPx it keeps that width and fades instead (vAlpha).
  float wide = uWidth * aSpan.z * projectionMatrix[1][1] * view.y / ((a.w + b.w) * .5);
  float r = max(wide, uMinPx) * .5;
  float pad = r * (1.0 + uHalo * 2.0) + 1.0;
  float end = step(0.0, position.x);
  vec2 s = mix(sa, sb, end) + dir * (end * 2.0 - 1.0) * pad + vec2(-dir.y, dir.x) * position.y * pad;
  // The position is written with w 1, so the capsule's coordinates interpolate straight across the screen.
  gl_Position = vec4(s / view, mix(a.z / a.w, b.z / b.w, end), 1.0);
  vAt = vec2(mix(-pad, len + pad, end), position.y * pad);
  vSize = vec2(len, r);
  vWorld = mix(wa.xyz, wb.xyz, end);
  vAlpha = aSpan.w * min(1.0, wide / uMinPx);
}
`

const FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform float uReveal;
uniform float uSoft;
uniform float uOpacity;
uniform float uChalk;
uniform float uGrit;
uniform float uPower;
uniform float uHalo;
uniform float uLight;
varying vec2 vAt;
varying vec2 vSize;
varying vec2 vTime;
varying vec3 vTint;
varying vec3 vWorld;
varying float vAlpha;
${NOISE}
void main() {
  float along = clamp(vAt.x, 0.0, vSize.x);
  float d = length(vec2(vAt.x - along, vAt.y));
  float cover = clamp(vSize.y + .5 - d, 0.0, 1.0);
  if (uHalo > 0.0) {
    float reach = vSize.y * uHalo * 2.0;
    cover += .35 * exp(-d * d / max(reach * reach * .22, 1e-3)) * (1.0 - cover);
  }
  float t = mix(vTime.x, vTime.y, vSize.x > 1e-3 ? along / vSize.x : 0.0);
  cover *= 1.0 - smoothstep(uReveal - uSoft, uReveal, t);
  if (uChalk > 0.0) {
    // Chalk skips the low spots of the stone, most of all at the stroke's edges.
    float grain = noise3(vWorld * uGrit) * .5 + noise3(vWorld * uGrit * 3.3) * .5;
    cover *= mix(1.0, smoothstep(.2, .46, grain + (1.0 - d / max(vSize.y, 1e-3)) * .36), uChalk);
  }
  float a = cover * uOpacity * vAlpha;
  if (a < .004) discard;
  vec3 color = uColor * vTint;
  gl_FragColor = uLight > .5 ? vec4(color * a * uPower, a) : vec4(color, a);
}
`

/** Creates an ink of `capacity` segments. Add its mesh to the scene, then append strokes at any time. */
export function createInk(o: InkOptions): Ink {
  const geometry = new THREE.InstancedBufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3))
  geometry.setIndex([0, 1, 2, 0, 2, 3])
  const a = new THREE.InstancedBufferAttribute(new Float32Array(o.capacity * 3), 3)
  const b = new THREE.InstancedBufferAttribute(new Float32Array(o.capacity * 3), 3)
  const span = new THREE.InstancedBufferAttribute(new Float32Array(o.capacity * 4), 4)
  const tint = new THREE.InstancedBufferAttribute(new Float32Array(o.capacity * 3), 3)
  for (const attribute of [a, b, span, tint]) attribute.setUsage(THREE.DynamicDrawUsage)
  geometry.setAttribute('aA', a)
  geometry.setAttribute('aB', b)
  geometry.setAttribute('aSpan', span)
  geometry.setAttribute('aTint', tint)
  geometry.instanceCount = 0
  const light = o.blend === 'light'
  const material = new THREE.ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    // Light is added to the colour behind it and counts as coverage, so it shows over the clear page as well.
    ...(light ? { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor } : {}),
    uniforms: {
      uViewport: { value: new THREE.Vector2(1, 1) },
      uColor: { value: new THREE.Vector3(...linear(o.color)) },
      uWidth: { value: o.width },
      uMinPx: { value: o.minPx ?? 1.1 },
      uReveal: { value: 1e6 },
      uSoft: { value: 0.012 },
      uOpacity: { value: o.opacity ?? 1 },
      uChalk: { value: o.chalk ?? 0 },
      uGrit: { value: o.grit ?? 60 },
      uPower: { value: o.power ?? 1 },
      uHalo: { value: o.halo ?? 0 },
      uLight: { value: light ? 1 : 0 },
    },
  })
  // Bind position to attribute 0. Firefox on macOS emulates a draw whose attribute 0 is not a per-vertex array.
  material.index0AttributeName = 'position'
  const mesh = new THREE.Mesh(geometry, material)
  mesh.frustumCulled = false
  mesh.layers.set(NO_SHADOW_LAYER)
  const viewport = new THREE.Vector4()
  mesh.onBeforeRender = (renderer) => {
    renderer.getCurrentViewport(viewport)
    material.uniforms.uViewport.value.set(viewport.z, viewport.w)
    material.uniforms.uMinPx.value = (o.minPx ?? 1.1) * renderer.getPixelRatio()
  }

  let count = 0
  let warned = false
  const white: [number, number, number] = [1, 1, 1]
  const put = (p: THREE.Vector3, q: THREE.Vector3, t0: number, t1: number, width: number, alpha: number, color: [number, number, number]) => {
    if (count >= o.capacity) {
      if (!warned) console.warn(`[roles] an ink of ${o.capacity} strokes is full`)
      warned = true
      return count - 1
    }
    a.setXYZ(count, p.x, p.y, p.z)
    b.setXYZ(count, q.x, q.y, q.z)
    span.setXYZW(count, t0, t1, width, alpha)
    tint.setXYZ(count, color[0], color[1], color[2])
    count++
    geometry.instanceCount = count
    for (const attribute of [a, b, span, tint]) attribute.needsUpdate = true
    return count - 1
  }
  // A stroke's own colour is stored relative to the ink's, since the shader multiplies the two.
  const base = linear(o.color)
  const relative = (hex?: string): [number, number, number] => {
    if (!hex) return white
    const c = linear(hex)
    return [c[0] / Math.max(base[0], 1e-4), c[1] / Math.max(base[1], 1e-4), c[2] / Math.max(base[2], 1e-4)]
  }

  return {
    mesh,
    line(points, s = {}) {
      const first = count
      const path = s.closed ? [...points, points[0]] : points
      let total = 0
      for (let i = 1; i < path.length; i++) total += path[i].distanceTo(path[i - 1])
      const from = s.from ?? 0
      const to = s.to ?? from
      const color = relative(s.color)
      let walked = 0
      for (let i = 1; i < path.length; i++) {
        const step = path[i].distanceTo(path[i - 1])
        const t0 = from + (to - from) * (walked / Math.max(total, 1e-6))
        walked += step
        const t1 = from + (to - from) * (walked / Math.max(total, 1e-6))
        put(path[i - 1], path[i], t0, t1, s.width ?? 1, s.alpha ?? 1, color)
      }
      return first
    },
    dot(at, s = {}) {
      return put(at, at, s.from ?? 0, s.from ?? 0, s.width ?? 1, s.alpha ?? 1, relative(s.color))
    },
    move(index, p, q) {
      a.setXYZ(index, p.x, p.y, p.z)
      b.setXYZ(index, q.x, q.y, q.z)
      a.needsUpdate = true
      b.needsUpdate = true
    },
    fade(index, alpha) {
      span.setW(index, alpha)
      span.needsUpdate = true
    },
    tint(index, hex) {
      const c = relative(hex)
      tint.setXYZ(index, c[0], c[1], c[2])
      tint.needsUpdate = true
    },
    reveal(time) { material.uniforms.uReveal.value = time },
    opacity(value) { material.uniforms.uOpacity.value = value },
    get count() { return count },
    dispose() {
      geometry.dispose()
      material.dispose()
    },
  }
}
