/**
 * The lit surface shader the role worlds share, and its shadow pass.
 *
 * One shader draws every surface of a world: wood, brass, glass, paper, stone, and the toon surfaces of the game
 * arena. A surface is a set of uniforms (a pattern, colours, a roughness, a metalness), so a world of thirty
 * materials links a handful of programs. Patterns are computed in the shader from the object's own coordinates, so
 * they need no texture files, and each fades to its mean where its detail would be finer than a pixel.
 *
 * Light is a key lamp with one shadow map, a sky and ground fill, and a painted studio: two soft boxes that every
 * surface reflects according to its roughness. The key's highlight is the first box, so a brass rim and a lacquered
 * board show the same lamp. The lamp is brightest in a pool around the shot's subject and falls off beyond it, so a
 * world fades into the dark page at its edges. A scene needs no three.js lights and no environment map.
 *
 * Colours are linear light. The stage's composite applies the display curve.
 */
import * as THREE from 'three'
import { NOISE } from './glsl'
import { linear } from './math'

/** Surface patterns, by the number the shader switches on. */
export const PATTERN = { plain: 0, wood: 1, brushed: 2, braid: 3, paper: 4, terrazzo: 5, mottled: 6, slate: 7, knurl: 8, powder: 9, mat: 10, weave: 11 } as const
export type PatternName = keyof typeof PATTERN

/**
 * How a surface uses its texture. `ink` prints the texture's alpha on the surface in the `ink` colour, `colour`
 * prints its colours, and `screen` shows it as a lit display. `decal` and `print` are for a quad that holds only
 * the print: the texture's alpha is the quad's coverage, in the `ink` colour or the texture's own.
 */
export const MAP = { none: 0, ink: 1, colour: 2, screen: 3, decal: 4, print: 5 } as const

/** How a surface is shaded: the studio's light, two flat tones with halftone dots between them, or unlit colour. */
export const STYLE = { studio: 0, toon: 1, flat: 2 } as const

/** The layer of objects that stay out of the shadow pass: lines, labels, glows, outlines. */
export const NO_SHADOW_LAYER = 1

export interface Surface {
  /** sRGB hex colours. `tone` is the pattern's second colour (grain, chips, strands, a toon shadow), `third` its third. */
  color: string
  tone?: string
  third?: string
  pattern?: PatternName
  /** Pattern cycles per world unit. */
  scale?: number
  /** Which object axis the grain runs along: 0 x, 1 y, 2 z. */
  grain?: 0 | 1 | 2
  roughness?: number
  metalness?: number
  /** Relief of the pattern in the shading, 0 for none. */
  bump?: number
  /** A clear lacquer over the surface, 0 to 1. In the toon style, the strength of the highlight band. */
  coat?: number
  opacity?: number
  /** Light the surface gives off, as an sRGB hex colour and a strength. */
  emissive?: string
  glow?: number
  map?: THREE.Texture | null
  mapMode?: keyof typeof MAP
  ink?: string
  side?: THREE.Side
  /** How much of the lamp's shadow the surface shows, 1 by default. */
  shadow?: number
  style?: keyof typeof STYLE
  /** Device pixels the surface swells along its normals, for an ink outline drawn as a back-facing hull. */
  outline?: number
  /** Draws just in front of the surface it lies on, without writing depth. */
  decal?: boolean
}

export interface StudioLook {
  /** The direction from the scene to the key lamp, and the lamp's colour as sRGB hex with a strength. */
  keyFrom: [number, number, number]
  key: string
  keyPower: number
  /** Fill from above and from below, sRGB hex with a shared strength. */
  sky: string
  ground: string
  fillPower: number
  /** The second soft box: the direction to it, its colour, and its strength. */
  boxFrom: [number, number, number]
  box: string
  boxPower: number
  /** How bright the studio's room is in reflections, as a multiple of the fill. 3 by default. */
  room?: number
  /** The dark the studio falls to, which distant surfaces fade toward between `fog[0]` and `fog[1]` world units. */
  backdrop: string
  fog: [number, number]
  /** Contact darkening: surfaces within `ao[1]` world units above y = `ao[0]` darken by up to `ao[2]`. */
  ao?: [number, number, number]
  /** The lamp's strength outside its pool, 0 to 1. 1 lights the whole world evenly. */
  poolDim?: number
  /** CSS pixels between the toon style's halftone dots. */
  dot?: number
}

const VERTEX = /* glsl */ `
uniform mat4 uShadowMatrix;
uniform float uShadowOffset;
uniform float uOutline;
uniform vec2 uViewport;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vObject;
varying vec3 vObjectNormal;
varying vec2 vUv;
varying vec3 vTint;
varying vec4 vShadow;
varying float vSeed;
void main() {
  mat4 model = modelMatrix;
  vSeed = 0.0;
  #ifdef USE_INSTANCING
    model = modelMatrix * instanceMatrix;
    vSeed = fract(dot(instanceMatrix[3].xyz, vec3(12.9898, 78.233, 37.719)));
  #endif
  vec4 world = model * vec4(position, 1.0);
  // Instances such as a flattened lens scale along each local axis independently. Undo that
  // stretch on the normal, including for the shadow offset. A collapsed instance has no area.
  mat3 basis = mat3(model);
  vec3 scale2 = vec3(dot(basis[0], basis[0]), dot(basis[1], basis[1]), dot(basis[2], basis[2]));
  vNormal = normalize(basis * (normal / max(scale2, vec3(1e-10))));
  if (uOutline > 0.0) {
    // An outline hull: every vertex moves out along its normal by a fixed number of pixels at its own depth.
    float w = (projectionMatrix * viewMatrix * world).w;
    world.xyz += vNormal * uOutline * w * 2.0 / (projectionMatrix[1][1] * uViewport.y);
  }
  vWorld = world.xyz;
  vObject = position;
  vObjectNormal = normal;
  vUv = uv;
  vTint = color;
  #ifdef USE_INSTANCING_COLOR
    vTint *= instanceColor;
  #endif
  // The lookup point sits uShadowOffset (1.6 texels) off the surface along its normal, so a lit face does not
  // shadow itself.
  vShadow = uShadowMatrix * vec4(world.xyz + vNormal * uShadowOffset, 1.0);
  gl_Position = projectionMatrix * viewMatrix * world;
}
`

const FRAGMENT = /* glsl */ `
uniform vec3 uBase;
uniform vec3 uTone;
uniform vec3 uThird;
uniform int uPattern;
uniform float uScale;
uniform int uGrain;
uniform float uRough;
uniform float uMetal;
uniform float uBump;
uniform float uCoat;
uniform float uOpacity;
uniform vec3 uEmissive;
uniform sampler2D uMap;
uniform int uMapMode;
uniform float uMapEncoded;
uniform vec4 uMapST;
uniform vec3 uInk;
uniform float uShadowShare;
uniform int uStyle;

uniform vec3 uKeyDir;
uniform vec3 uKey;
uniform vec3 uSky;
uniform vec3 uGround;
uniform vec3 uBoxDir;
uniform vec3 uBox;
uniform float uRoom;
uniform vec3 uBackdrop;
uniform vec2 uFog;
uniform vec3 uAo;
uniform vec4 uPool;
uniform float uPoolDim;
uniform float uDot;
uniform sampler2DShadow uShadowMap;
uniform float uShadowTexel;

varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vObject;
varying vec3 vObjectNormal;
varying vec2 vUv;
varying vec3 vTint;
varying vec4 vShadow;
varying float vSeed;
${NOISE}

// How much of a detail survives at this pixel, for a pattern coordinate in which the detail's period is 1: all of
// it while a period spans three pixels or more, none once it spans less than a pixel and a half. A pattern has no
// mip levels, so without this its fine grain turns to sparkle at a distance.
float lim1(float c) { return 1.0 - smoothstep(.3, .7, fwidth(c)); }
float lim2(vec2 c) { vec2 w = fwidth(c); return 1.0 - smoothstep(.3, .7, max(w.x, w.y)); }
// Value noise that settles to its mean where its lattice is too fine for the pixel.
float nz2(vec2 c) { return mix(.5, noise2(c), lim2(c)); }

// The painted studio as seen along d by a surface of the given roughness: a dim room that is darkest at the
// horizon, the key's soft box, and a second box. A rough surface sees each box wider and dimmer.
vec3 studio(vec3 d, float rough) {
  float up = d.y * .5 + .5;
  vec3 c = mix(uGround, uSky, smoothstep(0.0, 1.0, up)) * uRoom * mix(.35, 1.0, smoothstep(0.0, .5 + rough * .4, abs(d.y)));
  float blur = mix(.012, .55, rough);
  float gain = 1.0 / (1.0 + 9.0 * rough * rough);
  float key = smoothstep(.9 - blur, .9 + blur * .25, dot(d, uKeyDir));
  float box = smoothstep(.86 - blur, .86 + blur * .25, dot(d, uBoxDir));
  // Split strip lights and a dark flag give metal edges alternating warm and cool reflections.
  float strip = abs(dot(d, vec3(.87, .36, -.34)) - .19);
  float bars = 1.0 - smoothstep(.018, .045 + blur, abs(strip - .085));
  float flag = smoothstep(.0, .17 + blur, abs(d.y - .08));
  return c * mix(.48, 1.0, flag) + (uKey * key * .87 + uBox * (box + bars * .78)) * gain;
}

// A rotated cross plus the centre. Each comparison is bilinearly filtered by the depth sampler.
float shadow() {
  vec3 p = vShadow.xyz / vShadow.w * .5 + .5;
  if (uShadowShare <= 0.0 || any(lessThan(p, vec3(0))) || any(greaterThan(p, vec3(1)))) return 1.0;
  p.z -= .00042;
  vec3 x = vec3(1.32, .56, 0) * uShadowTexel;
  vec3 y = vec3(-x.y, x.x, 0);
  return .2 * (texture(uShadowMap, p) + texture(uShadowMap, p + x) + texture(uShadowMap, p - x)
              + texture(uShadowMap, p + y) + texture(uShadowMap, p - y));
}

void main() {
  vec3 n = normalize(vNormal);
  if (!gl_FrontFacing) n = -n;
  vec3 view = normalize(cameraPosition - vWorld);

  // Pattern coordinates: q with x along the grain, and uvp on the object's dominant plane for flat patterns.
  vec3 q = uGrain == 0 ? vObject.xyz : (uGrain == 1 ? vObject.yzx : vObject.zxy);
  q = q * uScale + vSeed * 31.0;
  vec3 an = abs(vObjectNormal);
  vec2 uvp = (an.y >= an.x && an.y >= an.z ? vObject.xz : (an.x >= an.z ? vObject.zy : vObject.xy)) * uScale + vSeed * 17.0;

  vec3 albedo = uBase;
  float rough = uRough;
  float height = 0.0;

  if (uPattern == 1) {
    // Flat-sawn wood: rings bent by slow noise, long streaks, fine pores, and a slow change of tone along the board.
    float warp = fbm3(q * vec3(.3, 1.3, 1.3));
    float ring = q.y * 5.0 + q.z * 1.5 + warp * 5.0 + noise2(vec2(q.x * .4, q.y * 3.0)) * 1.5;
    float rings = mix(.5, smoothstep(.1, .9, .5 + .5 * sin(ring * 6.2832)), lim1(ring));
    float streak = nz2(vec2(q.x * .8, (q.y - q.z) * 26.0));
    float pores = nz2(vec2(q.x * 3.0, (q.y + q.z) * 120.0));
    float figure = fbm2(vec2(q.x * .5, q.y * 2.0 + q.z));
    albedo = mix(uBase, uTone, rings * .3 + streak * .28 + pores * .14 + figure * .28);
    rough += (pores - .5) * .12;
    height = rings * .3 + pores * .7;
  } else if (uPattern == 2) {
    // Brushed metal: long fine streaks that vary the roughness, and a slow patina.
    vec2 g = an.y >= an.x && an.y >= an.z ? uvp : vUv * uScale;
    float s = nz2(vec2(g.x * 1.2, g.y * 260.0)) * .6 + nz2(vec2(g.x * 5.0, g.y * 900.0)) * .4;
    albedo *= (.9 + .2 * s) * (.9 + .2 * fbm2(uvp * 1.7));
    rough += (s - .5) * .2;
    height = s;
  } else if (uPattern == 3) {
    // Braided cord: two strands crossing around the cord, from its uv (u along, v around), with a fleck strand.
    vec2 g = vec2(vUv.x * uScale, vUv.y * 6.0);
    float seen = min(lim1(g.x + g.y), lim1(g.x - g.y));
    float a = sin((g.x + g.y) * 6.2832);
    float b = sin((g.x - g.y) * 6.2832);
    float over = mix(.5, smoothstep(-.15, .15, a * b), seen);
    albedo = mix(uTone, uBase, over);
    albedo = mix(albedo, uThird, step(.86, hash21(floor(vec2(g.x * 2.0, g.y)))) * .85 * seen + .1 * (1.0 - seen));
    height = abs(a * b) * seen;
    rough += .1 * (1.0 - height);
  } else if (uPattern == 4) {
    // Paper: soft clouding and long fibres.
    float cloud = fbm2(uvp * 9.0);
    float fibre = nz2(vec2(uvp.x * 14.0 + cloud * 3.0, uvp.y * 240.0)) * nz2(vec2(uvp.x * 190.0, uvp.y * 11.0)) * 2.0;
    albedo = mix(uBase, uTone, cloud * .5 + fibre * .5);
    height = cloud * .4 + fibre * .6;
  } else if (uPattern == 5) {
    // Terrazzo: angular chips of two colours set in a fine-grained cement.
    vec2 cell = floor(uvp);
    vec2 f = fract(uvp);
    float best = 8.0;
    vec2 id = vec2(0.0);
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec2 o = vec2(float(x), float(y));
      vec2 h = hash22(cell + o);
      vec2 d = o + h - f;
      float t = hash21(cell + o + 3.7) * 3.1416;
      d = mat2(cos(t), -sin(t), sin(t), cos(t)) * d;
      float m = max(abs(d.x) * (1.0 + h.x), abs(d.y) * (1.0 + h.y) + d.x * .3);
      if (m < best) { best = m; id = cell + o; }
    }
    float size = .16 + .3 * hash21(id + 1.3);
    float edge = max(fwidth(uvp.x), fwidth(uvp.y));
    float chip = (1.0 - smoothstep(size - .03 - edge, size + edge, best)) * lim2(uvp * 1.5);
    float pick = hash21(id + 9.1);
    vec3 chipColor = pick < .45 ? uTone : (pick < .8 ? uThird : mix(uBase, vec3(1.0), .6));
    float grit = nz2(uvp * 60.0);
    albedo = mix(uBase * (.92 + .16 * grit), chipColor * (.9 + .2 * hash21(id)), chip);
    height = grit * .2;
  } else if (uPattern == 6) {
    // Mottled: slow clouding and a few bright specks, for bakelite, enamel, and leather.
    float cloud = fbm2(uvp * 3.0);
    float speck = step(.992, hash21(floor(uvp * 160.0))) * lim2(uvp * 160.0);
    albedo = mix(uBase, uTone, cloud) + speck * .06;
    height = cloud * .5 + nz2(uvp * 90.0) * .5;
  } else if (uPattern == 7) {
    // Slate: layered clouding with long faint cleft lines.
    float cloud = fbm2(uvp * 1.6);
    float cleft = nz2(vec2(uvp.x * 1.4, uvp.y * 26.0 + cloud * 4.0));
    albedo = mix(uBase, uTone, cloud * .7 + cleft * .3);
    height = cleft * .7 + nz2(uvp * 70.0) * .3;
    rough += (cloud - .5) * .1;
  } else if (uPattern == 8) {
    // Knurling: a cut diamond pattern around a knob, from its uv.
    vec2 g = vUv * vec2(uScale, uScale * .5);
    float k = mix(.25, max(abs(fract(g.x + g.y) - .5), abs(fract(g.x - g.y) - .5)), min(lim1(g.x + g.y), lim1(g.x - g.y)));
    height = k * 2.0;
    albedo *= .78 + .44 * k;
  } else if (uPattern == 9) {
    // Pressed powder: a dry, fine grain.
    float grain = mix(.5, hash21(floor(uvp * 520.0)), lim2(uvp * 520.0)) * .6 + nz2(uvp * 140.0) * .4;
    albedo *= .93 + .14 * grain;
    height = grain;
  } else if (uPattern == 10) {
    // A cutting mat: a printed grid, heavier every fifth line. Both grids fade before they would alias.
    vec2 w = fwidth(uvp);
    float span = max(w.x, w.y);
    vec2 fine = abs(fract(uvp - .5) - .5) / max(w, vec2(1e-5));
    vec2 major = abs(fract(uvp / 5.0 - .5) - .5) * 5.0 / max(w, vec2(1e-5));
    float line = (1.0 - clamp(min(fine.x, fine.y) - .1, 0.0, 1.0)) * (1.0 - smoothstep(.25, .6, span));
    float heavy = (1.0 - clamp(min(major.x, major.y) - .9, 0.0, 1.0)) * (1.0 - smoothstep(1.25, 3.0, span));
    float grit = nz2(uvp * 55.0);
    albedo = mix(uBase * (.9 + .2 * grit), uTone, line * .32 + heavy * .5);
    height = grit;
  } else if (uPattern == 11) {
    // A plain weave: warp and weft threads crossing.
    float w = sin(uvp.x * 6.2832) * sin(uvp.y * 6.2832) * lim2(uvp * 1.6);
    albedo = mix(uTone, uBase, .5 + .5 * w);
    height = abs(w);
  }

  albedo *= vTint;
  vec3 emissive = uEmissive * vTint;
  float alpha = uOpacity;
  if (uMapMode > 0) {
    vec4 m = texture2D(uMap, vUv * uMapST.xy + uMapST.zw);
    // A texture with no colour space holds sRGB bytes (the print atlas), which are decoded here.
    if (uMapEncoded > .5) m.rgb = mix(m.rgb / 12.92, pow((m.rgb + .055) / 1.055, vec3(2.4)), step(.04045, m.rgb));
    if (uMapMode == 1) { albedo = mix(albedo, uInk, m.a); rough = mix(rough, .7, m.a); }
    else if (uMapMode == 2) albedo = mix(albedo, m.rgb, m.a);
    else if (uMapMode == 3) { emissive += m.rgb * m.a; albedo *= 1.0 - m.a * .9; }
    else if (uMapMode == 4) { albedo = uInk * vTint; alpha *= m.a; }
    else { albedo = m.rgb * vTint; alpha *= m.a; }
  }

  if (uStyle == 2) {
    gl_FragColor = vec4(albedo + emissive, alpha);
    return;
  }

  // The pattern's height bends the normal, so grain and weave catch the lamp.
  if (uBump > 0.0) {
    vec3 dpdx = dFdx(vWorld);
    vec3 dpdy = dFdy(vWorld);
    vec3 r1 = cross(dpdy, n);
    vec3 r2 = cross(n, dpdx);
    float det = dot(dpdx, r1);
    vec3 grad = sign(det) * (dFdx(height) * r1 + dFdy(height) * r2);
    n = normalize(abs(det) * n - uBump * .02 * grad);
  }

  float ndl = max(dot(n, uKeyDir), 0.0);
  float ndv = clamp(dot(n, view), 0.0, 1.0);
  float lit = mix(1.0, shadow(), uShadowShare);
  // The lamp's pool: full strength around the subject, uPoolDim beyond it.
  float pool = mix(uPoolDim, 1.0, 1.0 - smoothstep(uPool.w * .55, uPool.w * 1.5, distance(vWorld, uPool.xyz)));
  float distanceTo = length(cameraPosition - vWorld);
  float haze = smoothstep(uFog.x, uFog.y, distanceTo);

  if (uStyle == 1) {
    // Toon: a flat lit tone and a flat shadow tone. Between them the shadow breaks into halftone dots on a screen
    // turned 45 degrees, larger toward the dark side, and a hard highlight band sits on glossy surfaces.
    float l = ndl * lit;
    float t = smoothstep(.05, .62, l);
    vec2 g = mat2(.7071, -.7071, .7071, .7071) * gl_FragCoord.xy / uDot;
    float d = length(fract(g) - .5);
    float r = (1.0 - t) * .78;
    float aa = .58 / uDot;
    float dots = 1.0 - smoothstep(r - aa, r + aa, d);
    vec3 color = mix(albedo, uTone * vTint, dots);
    // A second, crisp ink cut inside the shadow and a sliver of paper at grazing angles.
    color *= .76 + .24 * smoothstep(.10, .14, l);
    float edge = (1.0 - smoothstep(.22, .29, ndv)) * smoothstep(-.4, .4, n.y);
    color = mix(color, uThird, edge * .64 * uCoat);
    float spec = pow(max(dot(n, normalize(uKeyDir + view)), 0.0), 48.0) * lit;
    color = mix(color, uThird, smoothstep(.31, .44, spec) * uCoat);
    color *= .9 + .1 * (n.y * .5 + .5);
    color = color * mix(.55, 1.0, pool) + emissive;
    gl_FragColor = vec4(mix(color, uBackdrop, haze), alpha);
    return;
  }

  float contact = 1.0 - uAo.z * (1.0 - smoothstep(0.0, max(uAo.y, 1e-4), vWorld.y - uAo.x));
  // Raking light across a miniature. Fade the key towards the far side of the shot and cool
  // the shadows, keeping the printed face of a device distinct from its surround.
  vec3 fromCentre = (vWorld - uPool.xyz) / uPool.w;
  float rake = smoothstep(-.8, .85, dot(fromCentre, uKeyDir));
  float key = ndl * lit * pool * mix(.51, 1.06, rake);
  vec3 fill = mix(uGround, uSky, n.y * .5 + .5) * contact * mix(.45, 1.0, pool);
  fill *= mix(.64, 1.0, lit);
  vec3 diffuse = albedo * (uKey * key + fill) * (1.0 - uMetal);

  // Fine diagonal engraving in the shade of opaque solids. Object-space lines stay fixed to
  // the surface as the camera turns. Fade them before the spacing drops below two pixels.
  if (uOpacity == 1.0 && uMapMode == 0) {
    float cut = dot(vObject, vec3(23.0, 37.0, -29.0));
    float stroke = 1.0 - smoothstep(.04, .24, abs(fract(cut) - .5));
    float hatch = stroke * lim1(cut) * (1.0 - smoothstep(.0, .42, key));
    diffuse *= 1.0 - .24 * hatch;
  }

  vec3 f0 = mix(vec3(.04), albedo, uMetal);
  float grazing = pow(1.0 - ndv, 5.0);
  vec3 fresnel = f0 + (max(vec3(1.0 - rough), f0) - f0) * grazing;
  vec3 reflected = reflect(-view, n);
  // The key's box dims in the lamp's shadow, and the room dims near a contact and outside the pool.
  float seen = mix(.45, 1.0, lit) * contact * mix(.35, 1.0, pool);
  vec3 gloss = studio(reflected, clamp(rough, .02, 1.0)) * seen * fresnel;
  if (uCoat > 0.0) gloss += studio(reflected, .06) * (.04 + .96 * grazing) * uCoat * seen;
  // The back light follows the curved silhouette, leaving fronts and labels legible.
  float rim = smoothstep(.24, .94, dot(n, uBoxDir)) * (1.0 - ndv);
  gloss += uBox * (rim * rim * .38 * seen) * mix(vec3(1), albedo, uMetal);
  vec3 color = diffuse + emissive + gloss;
  if (uOpacity < 1.0 && uMapMode < 4) {
    // Glass and liquids: the body shows through by its opacity, and what the surface reflects stays at full
    // strength, so a clear pane still carries the lamp's highlight.
    alpha = clamp(uOpacity + dot(gloss, vec3(.3333)), 0.0, 1.0);
    color = ((diffuse + emissive) * uOpacity + gloss) / max(alpha, 1e-3);
  }

  gl_FragColor = vec4(mix(color, uBackdrop, haze), alpha);
}
`

const DEPTH_VERTEX = /* glsl */ `
void main() {
  mat4 model = modelMatrix;
  #ifdef USE_INSTANCING
    model = modelMatrix * instanceMatrix;
  #endif
  gl_Position = projectionMatrix * viewMatrix * model * vec4(position, 1.0);
}
`
const DEPTH_FRAGMENT = /* glsl */ `
void main() { gl_FragColor = vec4(1.0); }
`

/** The camera layer mask primePipelines draws with (PRIME_LAYER in stage/gpu.ts). */
const PRIME_MASK = (1 << 31) >>> 0

export interface Studio {
  /** A material for one surface. Every one shares the studio's light. */
  surface(surface: Surface): THREE.ShaderMaterial
  /** Changes a surface's colours (sRGB hex) after it was made. */
  recolor(material: THREE.ShaderMaterial, color: string, tone?: string): void
  /** Centres the lamp's pool and the shadow map on a subject `radius` world units across. */
  focus(centre: THREE.Vector3, radius: number): void
  /** Draws the shadow map when the renderer asks for one. Call from the scene's onBeforeRender. */
  shadows(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): void
  /** Hidden meshes that carry the shadow pass's material, so the stage compiles its programs with the scene. */
  warmups: THREE.Object3D
  /** Frees the shadow map's storage. The next frame that asks for shadows allocates and draws it again. */
  release(): void
  dispose(): void
}

/**
 * Creates a world's studio: its light, its surfaces, and its shadow map of `size` texels square. Objects on
 * NO_SHADOW_LAYER stay out of the shadow pass. The shadow map is drawn inside the scene's own render call when the
 * stage sets renderer.shadowMap.needsUpdate, which it does for every frame in which the world moved.
 */
export function createStudio(look: StudioLook, size = 1024): Studio {
  const scaled = (hex: string, power: number) => new THREE.Vector3(...linear(hex)).multiplyScalar(power)
  const keyDir = new THREE.Vector3(...look.keyFrom).normalize()
  const shadowCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10)
  shadowCamera.layers.set(0)
  const shadowMatrix = new THREE.Matrix4()
  // 16-bit depth compared by the sampler, with a one-channel colour attachment that is never read.
  const depthTexture = new THREE.DepthTexture(size, size, THREE.UnsignedShortType)
  depthTexture.compareFunction = THREE.LessEqualCompare
  depthTexture.magFilter = THREE.LinearFilter
  depthTexture.minFilter = THREE.LinearFilter
  const shadowTarget = new THREE.WebGLRenderTarget(size, size, { depthBuffer: true, depthTexture, stencilBuffer: false, format: THREE.RedFormat, type: THREE.UnsignedByteType, generateMipmaps: false })
  let drawn = false
  let allocated = false
  let drawing = false
  let stale = true

  const shared = {
    uKeyDir: { value: keyDir },
    uKey: { value: scaled(look.key, look.keyPower) },
    uSky: { value: scaled(look.sky, look.fillPower) },
    uGround: { value: scaled(look.ground, look.fillPower) },
    uBoxDir: { value: new THREE.Vector3(...look.boxFrom).normalize() },
    uBox: { value: scaled(look.box, look.boxPower) },
    uRoom: { value: look.room ?? 3 },
    uBackdrop: { value: new THREE.Vector3(...linear(look.backdrop)) },
    uFog: { value: new THREE.Vector2(...look.fog) },
    uAo: { value: new THREE.Vector3(...(look.ao ?? [0, 0.5, 0])) },
    uPool: { value: new THREE.Vector4(0, 0, 0, 100) },
    uPoolDim: { value: look.poolDim ?? 1 },
    uDot: { value: 8 },
    uViewport: { value: new THREE.Vector2(1, 1) },
    uShadowMap: { value: depthTexture },
    uShadowTexel: { value: 1 / size },
    uShadowOffset: { value: 0.01 },
    uShadowMatrix: { value: shadowMatrix },
  }
  const materials = new Set<THREE.ShaderMaterial>()
  const depthMaterial = new THREE.ShaderMaterial({ vertexShader: DEPTH_VERTEX, fragmentShader: DEPTH_FRAGMENT, side: THREE.DoubleSide, colorWrite: false })
  // Bind position to attribute 0 in every program. Firefox on macOS emulates a draw whose attribute 0 is not an
  // array, and a surface's unset vertex colour could otherwise take that slot.
  depthMaterial.index0AttributeName = 'position'

  // The shadow pass draws every caster with depthMaterial as the scene's override. These two meshes give the
  // stage's compile a mesh and an instanced mesh that carry it, so both programs link before the first frame. A
  // program is keyed on whether its instances carry a colour, and every instanced mesh of a world does.
  const warmups = new THREE.Group()
  const warmGeometry = new THREE.BoxGeometry(0.01, 0.01, 0.01)
  const warmInstances = new THREE.InstancedMesh(warmGeometry, depthMaterial, 1)
  warmInstances.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(3).fill(1), 3)
  warmups.add(new THREE.Mesh(warmGeometry, depthMaterial), warmInstances)
  warmups.visible = false

  const lightView = new THREE.Vector3()
  const viewport = new THREE.Vector4()
  const focus = (centre: THREE.Vector3, radius: number) => {
    shared.uPool.value.set(centre.x, centre.y, centre.z, radius)
    // The map reaches twice the radius out from the subject on each side, wide enough for casters beside it. Its
    // centre moves in whole texels, so a shadow's edge does not crawl as the camera travels.
    const reach = radius * 2
    const texel = (reach * 2) / size
    shadowCamera.left = -reach
    shadowCamera.right = reach
    shadowCamera.top = reach
    shadowCamera.bottom = -reach
    shadowCamera.near = 0.1
    shadowCamera.far = reach * 4
    shadowCamera.position.copy(centre).addScaledVector(keyDir, reach * 2)
    shadowCamera.lookAt(centre)
    shadowCamera.updateMatrixWorld()
    lightView.copy(centre).applyMatrix4(shadowCamera.matrixWorldInverse)
    shadowCamera.translateX(lightView.x - Math.round(lightView.x / texel) * texel)
    shadowCamera.translateY(lightView.y - Math.round(lightView.y / texel) * texel)
    shadowCamera.updateMatrixWorld()
    shadowCamera.updateProjectionMatrix()
    shadowMatrix.multiplyMatrices(shadowCamera.projectionMatrix, shadowCamera.matrixWorldInverse)
    shared.uShadowOffset.value = texel * 1.6
    stale = true
  }
  focus(new THREE.Vector3(), 3)

  return {
    surface(s) {
      const clear = (s.opacity ?? 1) < 1 || s.mapMode === 'decal' || s.mapMode === 'print'
      const material = new THREE.ShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        vertexColors: true,
        transparent: clear,
        depthWrite: !clear && !s.decal,
        side: s.outline ? THREE.BackSide : s.side ?? THREE.FrontSide,
        polygonOffset: !!s.decal,
        polygonOffsetFactor: s.decal ? -2 : 0,
        polygonOffsetUnits: s.decal ? -2 : 0,
        uniforms: {
          ...shared,
          uBase: { value: new THREE.Vector3(...linear(s.color)) },
          uTone: { value: new THREE.Vector3(...linear(s.tone ?? s.color)) },
          uThird: { value: new THREE.Vector3(...linear(s.third ?? s.tone ?? s.color)) },
          uPattern: { value: PATTERN[s.pattern ?? 'plain'] },
          uScale: { value: s.scale ?? 1 },
          uGrain: { value: s.grain ?? 0 },
          uRough: { value: s.roughness ?? 0.6 },
          uMetal: { value: s.metalness ?? 0 },
          uBump: { value: s.bump ?? 0 },
          uCoat: { value: s.coat ?? 0 },
          uOpacity: { value: s.opacity ?? 1 },
          uEmissive: { value: s.emissive ? new THREE.Vector3(...linear(s.emissive)).multiplyScalar(s.glow ?? 1) : new THREE.Vector3() },
          uMap: { value: s.map ?? null },
          uMapMode: { value: s.map ? MAP[s.mapMode ?? 'colour'] : MAP.none },
          uMapEncoded: { value: s.map?.colorSpace === THREE.NoColorSpace ? 1 : 0 },
          uMapST: { value: new THREE.Vector4(1, 1, 0, 0) },
          uInk: { value: new THREE.Vector3(...linear(s.ink ?? '#000000')) },
          uShadowShare: { value: s.shadow ?? 1 },
          uStyle: { value: s.outline ? STYLE.flat : STYLE[s.style ?? 'studio'] },
          uOutline: { value: s.outline ?? 0 },
        },
      })
      material.index0AttributeName = 'position'
      materials.add(material)
      return material
    },
    recolor(material, color, tone) {
      material.uniforms.uBase.value.set(...linear(color))
      if (tone) material.uniforms.uTone.value.set(...linear(tone))
    },
    focus,
    shadows(renderer, scene, camera) {
      if (drawing) return
      renderer.getCurrentViewport(viewport)
      shared.uViewport.value.set(viewport.z, viewport.w)
      shared.uDot.value = (look.dot ?? 5) * renderer.getPixelRatio()
      const priming = camera.layers.mask === PRIME_MASK
      let casters = 1
      if (priming) {
        // A priming draw shows one object on its own layer. The pass draws that object alone if it casts, so each
        // priming frame builds one caster's pipeline state instead of every caster's in one frame. The first
        // priming draw runs the pass even for an object that casts nothing, because every surface samples the map.
        let casts = false
        scene.traverse((object) => {
          if ((object.layers.mask & PRIME_MASK) !== 0 && (object.layers.mask & 1) !== 0) casts = true
        })
        if (!casts && allocated) return
        casters = casts ? PRIME_MASK : 0
      } else if (drawn && !stale && !renderer.shadowMap.needsUpdate) return
      drawing = true
      const target = renderer.getRenderTarget()
      const override = scene.overrideMaterial
      scene.overrideMaterial = depthMaterial
      shadowCamera.layers.mask = casters
      // A draw that throws must not leave the scene on the depth material, which writes no colour.
      try {
        renderer.setRenderTarget(shadowTarget)
        renderer.clear(true, true, false)
        renderer.render(scene, shadowCamera)
        allocated = true
        if (!priming) { drawn = true; stale = false }
      } finally {
        shadowCamera.layers.mask = 1
        scene.overrideMaterial = override
        renderer.setRenderTarget(target)
        drawing = false
      }
    },
    warmups,
    release() {
      shadowTarget.dispose()
      drawn = false
      allocated = false
    },
    dispose() {
      for (const material of materials) material.dispose()
      depthMaterial.dispose()
      warmGeometry.dispose()
      warmInstances.dispose()
      shadowTarget.dispose()
      depthTexture.dispose()
    },
  }
}
