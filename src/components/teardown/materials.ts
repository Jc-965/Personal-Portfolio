/**
 * Shader materials for the teardown's unlit planes: the app screens, which
 * develop from colored glyphs on the screen's dark base into the sharp
 * capture in a diagonal scan, and the code layer. Both write premultiplied
 * colour into the linear product target and are never lit or tone-mapped,
 * so a developed screen keeps the capture's exact colours. GLSL_COMMON
 * (stage/glsl.ts) is shared with the composite pass.
 */
import * as THREE from 'three'
import { CHAPTER_RAMP, GLSL_COMMON, glslFloat } from '../stage/glsl'
import { CODE } from './rig'

/**
 * Densest glyph an undeveloped screen cell draws. A bright region of the capture (a white button, a thumbnail) is
 * a field of this glyph until it resolves, so it must stay open at a 6.5 px cell. The next glyph, x, packs a
 * peeling card's thumbnail into a solid block that looks like the screen behind it tearing.
 */
const SCREEN_TOP = Array.from(CHAPTER_RAMP).indexOf('+')

const PLANE_VERTEX = /* glsl */ `
out vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

const SCREEN_FRAGMENT = /* glsl */ `
uniform sampler2D uMap;
const float SHARPEN = -0.55;
uniform sampler2D uAtlas;
uniform float uGlyphs;
uniform vec2 uCell;
uniform float uDevelop;
uniform float uOpacity;
uniform vec2 uHalf;
uniform float uRadius;
uniform vec2 uTexSize;
uniform float uSeed;
in vec2 vUv;
out vec4 fragColor;
${GLSL_COMMON}
// The app's screen background #05070c in linear light. An undeveloped cell paints it under its glyph, so the screen
// stays opaque at every develop value and nothing behind it shows through.
const vec3 SCREEN_BASE = vec3(.00152, .00212, .00368);
void main() {
  // Every derivative is taken before the discard, while all four pixels of the quad are still running.
  float sd = roundRect((vUv * 2.0 - 1.0) * uHalf, uHalf, uRadius);
  float mask = clamp(.5 - sd / max(fwidth(sd), 1e-6), 0.0, 1.0);
  vec2 grid = gl_FragCoord.xy / uCell;
  vec2 cell = floor(grid);
  vec2 local = fract(grid);
  vec2 dx = dFdx(vUv);
  vec2 dy = dFdy(vUv);
  vec2 centerUv = vUv - dx * (local.x - .5) * uCell.x - dy * (local.y - .5) * uCell.y;
  float lodCell = log2(max(1.0, max(length(dx * uTexSize), length(dy * uTexSize)) * uCell.y));
  // A small negative bias keeps trilinear filtering from blending in the half-resolution mip, which softens the
  // UI's text while the screen draws at one to two thirds of the capture's size. Anisotropic filtering covers the
  // turned views, so the bias stays small enough not to shimmer.
  vec4 developed = texture(uMap, vUv, SHARPEN);
  if (mask <= 0.0) discard;

  // Cells develop in a scan from the screen's top left corner to its bottom right, with a little jitter, each over
  // a quarter of the develop. The near-equal weights run the scan front along the screen's diagonal, so it never
  // reads as a horizontal band.
  float order = clamp(centerUv.x * .45 + (1.0 - centerUv.y) * .55, 0.0, 1.0) * .9 + hash12(cell + uSeed) * .1;
  float resolved = staggered(order, .25, uDevelop);
  vec3 color = developed.rgb;
  if (resolved < 1.0) {
    // Glyphs fade out over the dark UI, so its background stays a clean base, and brighten a little at the scan
    // front. The lift and the boost stay low so the front never flares to white over the screen's colours. The cap
    // at SCREEN_TOP keeps the UI's white buttons, white text, and bright thumbnails as open characters, and cells
    // above .55 lightness thin toward the dots and dim toward .55, so a bright thumbnail is an open field on the
    // base instead of a packed block, and only its edges stand out from the forming screen.
    vec3 cellColor = textureLod(uMap, centerUv, lodCell).rgb;
    float l = lightness(cellColor);
    float density = min(pow(l, .8), ${glslFloat(SCREEN_TOP)} / (uGlyphs - 1.0)) * (1.0 - .5 * smoothstep(.55, .95, l));
    float glyphAlpha = glyphMask(uAtlas, uGlyphs, glyphIndex(density, uGlyphs), local) * smoothstep(.08, .35, l);
    vec3 glyph = lifted(cellColor, .1) * mix(1.0, .55, smoothstep(.6, .95, l)) * (1.0 + 0.4 * resolved * (1.0 - resolved));
    color = mix(mix(SCREEN_BASE, glyph, glyphAlpha), developed.rgb, resolved);
  }
  fragColor = vec4(color, 1.0) * (mask * uOpacity);
}
`

const CODE_FRAGMENT = /* glsl */ `
uniform sampler2D uMap;
uniform float uOpacity;
in vec2 vUv;
out vec4 fragColor;
${GLSL_COMMON}
const vec2 HALF = vec2(${glslFloat(CODE.hx)}, ${glslFloat(CODE.hy)});
void main() {
  float sd = roundRect((vUv * 2.0 - 1.0) * HALF, HALF, ${glslFloat(CODE.radius)});
  float mask = clamp(.5 - sd / max(fwidth(sd), 1e-6), 0.0, 1.0);
  vec4 code = texture(uMap, vUv);
  if (mask <= 0.0) discard;
  // The 1.4 gain lifts the amber above 1.0 into the composite's highlight shoulder, so the code reads as emitted light.
  fragColor = vec4(code.rgb * 1.4, 1.0) * (mask * uOpacity);
}
`

/**
 * Output is premultiplied, so the blend adds colour as written and lets the
 * product target accumulate coverage in alpha for the composite.
 */
const PREMULTIPLIED: THREE.ShaderMaterialParameters = {
  glslVersion: THREE.GLSL3,
  transparent: true,
  toneMapped: false,
  blending: THREE.CustomBlending,
  blendEquation: THREE.AddEquation,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneMinusSrcAlphaFactor,
  blendSrcAlpha: THREE.OneFactor,
  blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
}

/**
 * A screen or card plane. `uCell` is the glyph cell in device pixels and must
 * match the composite's, so glyphs on the screen and in the room share one
 * grid. `uHalf` and `uRadius` are the plane's world half-extents and corner
 * radius, `uTexSize` the map's size in texels.
 */
export function createScreenMaterial(map: THREE.Texture, atlas: THREE.Texture): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    ...PREMULTIPLIED,
    uniforms: {
      uMap: { value: map },
      uAtlas: { value: atlas },
      uGlyphs: { value: Array.from(CHAPTER_RAMP).length },
      uCell: { value: new THREE.Vector2(6, 13) },
      uDevelop: { value: 0 },
      uOpacity: { value: 0 },
      uHalf: { value: new THREE.Vector2(1, 1) },
      uRadius: { value: 0 },
      uTexSize: { value: new THREE.Vector2(1, 1) },
      uSeed: { value: 0 },
    },
    vertexShader: PLANE_VERTEX,
    fragmentShader: SCREEN_FRAGMENT,
  })
}

/** The code layer: the code texture, unlit, with its corners rounded to CODE.radius. */
export function createCodeMaterial(map: THREE.Texture): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    ...PREMULTIPLIED,
    uniforms: { uMap: { value: map }, uOpacity: { value: 0 } },
    vertexShader: PLANE_VERTEX,
    fragmentShader: CODE_FRAGMENT,
  })
}
