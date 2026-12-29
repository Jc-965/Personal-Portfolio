/**
 * The hero's two shader passes.
 *
 * SCENE samples the world once per character cell. Its target is a texture of one texel per cell, and each
 * texel holds the cell's brightness in r, a depth fade in g (1 near, 0 far), the material id over 8 in b, and in a
 * the line of the name that was hit (1 for the first line, 0 for the second). A cell of the pine holds its atlas
 * cell over 255 in a instead.
 *
 * GLYPHS covers the canvas. It finds the cell under each pixel, takes the glyph for that cell's brightness from
 * the atlas, and tints it by depth and material. A cell of the pine shows the one mark the scene pass named.
 *
 * In world space x points right, y up, and z away from the opening camera. Screen space runs from -aspect to
 * aspect in x and from -1 to 1 in y.
 */
import { CAMERA, LOOK_PAN, PINE_CELLS, PINE_SIZE } from './world'

/** GLSL float literal, so integers never land in a mix() as ints. */
const f = (n: number) => (Number.isInteger(n) ? `${n}.0` : `${n}`)

/** One triangle that covers the viewport, built from gl_VertexID, so the draw binds no vertex buffer. */
export const VERTEX = `#version 300 es
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`

/**
 * Scene pass uniforms:
 * - uGrid: columns and rows of the character grid, which is the size of the render target.
 * - uCamera: world position and vertical tilt.
 * - uLook: the same pointer pan for the name, the arch and the terrain.
 * - uProgress: scroll progress along the camera path, 0 to 1.
 * - uName: signed distance field of the lettering, with the edge at 0.5. uNamePos and uNameSize: the slab's centre
 *   and size in world units. uNameSpread: the world distance that the field's range of 0 to 1 spans.
 * - uNameEye: where the lettering is seen from. The slab is a few units ahead of the opening camera while the arch is
 *   24 away, so it has its own eye (nameEye in world.ts).
 * - uNameHalo: how much the scene darkens around the letters, 0 to 1, where they stand in front of bright lines.
 * - uNameOpacity: fades the lettering with the introduction.
 * - uPine: world x and z of the pine's foot. The shader reads the ground's height there itself.
 *
 * uGate holds the centre and scale of the arch. Materials are 1 ground, 2 ribs and hoops,
 * 3 inner hoop, 4 pillars, 5 lettering, 6 the pine. The sky has material 0.
 */
export const SCENE = `#version 300 es
precision highp float;
out vec4 fragColor;
uniform vec2 uGrid;
uniform vec4 uCamera;
uniform vec2 uLook;
uniform float uProgress;
uniform float uAspect;
uniform sampler2D uName;
uniform vec3 uNamePos;
uniform vec3 uNameEye;
uniform vec2 uNameSize;
uniform float uNameSpread;
uniform float uNameOpacity;
uniform float uNameHalo;
const float PI = 3.14159265;
const float FAR = 85.0;
uniform vec4 uGate;
uniform vec2 uPine;
// Atlas cell of each cell of the pine, bottom row first and left to right. Cell 0 is empty.
const float PINE[${PINE_CELLS.length}] = float[${PINE_CELLS.length}](${PINE_CELLS.map(f).join(', ')});

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.0), f.x), f.y);
}
float terrain(vec2 p) {
  float dx = (p.x - 4.0) * .13;
  float corridor = 1.0 - exp(-dx * dx);
  return -2.3 + corridor * (sin(p.x * .22) * cos(p.y * .13) * 2.6 + noise(p * .18) * 2.0);
}
float box(vec3 p, vec3 size) {
  vec3 q = abs(p) - size;
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0);
}
float ring(vec3 p, float radius, float thickness) {
  return length(vec2(length(p.xy) - radius, p.z)) - thickness;
}
mat2 rotate(float a) { return mat2(cos(a), -sin(a), sin(a), cos(a)); }
float line(float v, float width) { return 1.0 - smoothstep(0.0, width, abs(fract(v + .5) - .5)); }

const vec3 LIGHT = vec3(-.48, .72, -.5);

// The opening silhouette stays hollow. A double rail, a thin rocking hoop, and four large
// keystones interrupt the rhythm of the thirty-six short ribs.
vec2 arch(vec3 q) {
  float r = length(q.xy);
  float a = atan(q.y, q.x);
  float spoke = abs(fract(a * (18.0 / PI) + .5) - .5);
  float key = step(.975, cos(4.0 * a));
  float d = min(ring(q, 5.1, .17), ring(q - vec3(0,0,1.35), 5.1, .17));
  d = min(d, ring(q, 5.82, .095));
  d = min(d, box(vec3(r - 5.43, spoke * .94, q.z - .65), vec3(.38 + .18 * key, .037 + .085 * key, .7)));
  // Fine shortened ticks between the ribs are only visible as the camera draws close.
  if (uProgress > .22) {
    float tick = box(vec3(r - 5.7, (.5 - spoke) * .94, q.z), vec3(.155, .026, .05));
    d = min(d, tick + .25 * (1.0 - smoothstep(.22, .41, uProgress)));
  }
  q.xz = rotate(.09 + .22 * smoothstep(.22, .66, uProgress)) * q.xz;
  float inside = ring(q, 4.65, .07);
  return inside < d ? vec2(inside, 3) : vec2(d, 2);
}

vec2 geometry(vec3 p) {
  // No ground can rise above 2.3. High rays can advance without
  // evaluating the valley noise on each step.
  vec2 res = vec2(p.y > 3. ? p.y - 2.3 : (p.y - terrain(p.xz)) * .55, 1);
  vec3 q = (p - uGate.xyz) / uGate.w;
  // Bound both sides of the hollow arch, including the tilted hoop.
  float bound = max(abs(q.z) - 2.45, abs(length(q.xy) - 5.1) - 1.05);
  if (bound * uGate.w < res.x) {
    if (bound > .3) res.x = bound * uGate.w;
    else {
      vec2 hit = arch(q);
      if (hit.x * uGate.w < res.x) res = vec2(hit.x * uGate.w, hit.y);
    }
  }
  float d = box(p - vec3(-7.5, 3.0, -1.0), vec3(.38, 6.0, .7));
  d = min(d, box(p - vec3(-10, 5, 22), vec3(.8, 9, 1.1)));
  d = min(d, box(p - vec3(19, 6.5, 32), vec3(.8, 11, 1.1)));
  // A pair of low way markers rises on the far side of the arch, then a more distant pair.
  if (uProgress > .34) {
    vec3 lane = vec3(abs(p.x - uGate.x), p.y, p.z);
    float near = smoothstep(.34, .55, uProgress);
    float far = smoothstep(.50, .73, uProgress);
    d = min(d, box(lane - vec3(3.7, -6.5 + near * 6.8, 26), vec3(.27, 3, .43)));
    d = min(d, box(lane - vec3(2.6, -7.5 + far * 8.5, 37), vec3(.18, 4, .38)));
  }
  if (d < res.x) res = vec2(d, 4);
  return res;
}

// The darkening at this cell from the lettering beside it, set by lettering().
float veil = 0.;

// Sample the extruded name at its face and rear edge. The short side walls stay darker than the
// face, leaving the counters open.
vec2 lettering(vec3 ro, vec3 rd) {
  if (uNameOpacity <= 0.0) return vec2(0, 1);
  float t = (uNamePos.z - .1 - ro.z) / rd.z;
  vec2 uv = (ro.xy + rd.xy * t - uNamePos.xy) / uNameSize + .5;
  if (any(lessThan(uv, vec2(0))) || any(greaterThan(uv, vec2(1.)))) return vec2(0, 1);
  vec2 back = uv + rd.xy * .19 / (rd.z * uNameSize);
  float edge = textureLod(uName, vec2(uv.x, 1.0 - uv.y), 0.0).r;
  float sd = (edge - .5) * uNameSpread;
  // The field is .5 at the letters' edge and rises to 1 away from them.
  veil = uNameHalo * (1. - smoothstep(.62, .9, edge));
  float wall = textureLod(uName, vec2(back.x, 1.0 - back.y), 0.0).r;
  float face = 1.0 - smoothstep(-.68, .42, sd * uGrid.y / t);
  float light = max(face * (.86 + .04 * uv.y), .36 * step(wall, .5));
  light *= uNameOpacity;
  return vec2(light, step(.5, uv.y));
}

// Etched brass floats in front of the arch. Project the thin relief analytically
// once per glyph rather than adding geometry to all eighty ray marching steps.
float dial(vec3 ro, vec3 rd, float limit) {
  float t = (uGate.z - 1.28 * uGate.w - ro.z) / rd.z;
  if (t <= 0. || t > limit) return 0.;
  vec2 p = (ro.xy + t * rd.xy - uGate.xy) / uGate.w;
  float r = length(p);
  if (r < 3.1 || r > 7.8) return 0.;
  float a = atan(p.y, p.x) / (2. * PI);
  float wind = smoothstep(.10, .46, uProgress);
  float open = smoothstep(.31, .57, uProgress);
  float radius = 5.44 + wind * .97;
  float d = r - radius;
  float graduation = abs(fract(a * 48. - 2. * wind + .5) - .5);
  float sector = abs(fract(a * 8. - wind / 3. + .5) - .5);
  float major = 1. - smoothstep(.03, .10, sector);
  float width = max(.05, t / uGrid.y * .9);
  float rim = 1. - smoothstep(.025, width + .065, abs(d));
  float tick = (1. - smoothstep(.05, .24, graduation)) *
               (1. - smoothstep(.12, .18 + width, abs(d - .14 - .2 * major) - .25 * major));
  float bracket = (1. - smoothstep(.25, .28, sector)) * rim;
  float tip = abs(d - .63) + sector * 5.;
  float diamond = 1. - smoothstep(.23, .37, tip);
  float halo = smoothstep(.045, .24, uProgress) * max(bracket * .88, max(tick, diamond));
  // A broken inner iris contracts while the outer dial unfolds, then releases.
  float petal = abs(fract(a * 6. + wind * .58 + .5) - .5);
  float inner = r - (4.55 - .54 * wind + open * 2.0);
  float copper = (1. - smoothstep(.026, width + .07, abs(inner))) * step(.12, petal);
  float glint = 1. - smoothstep(.07, .22, abs(inner) + 1.9 * abs(petal - .13));
  float iris = max(glint, .76 * copper) * smoothstep(.08, .28, uProgress) * (1. - open);
  return max(halo, iris);
}

// A long exposure of dawn behind the gate. Two layers of foothills cut the disc
// at different depths and the water catches the last few lines of amber.
float dawn(vec3 ro, vec3 rd) {
  float rise = smoothstep(.34, .76, uProgress);
  vec2 p = ro.xy + rd.xy * ((59. - ro.z) / rd.z) - uGate.xy;
  float ridge = 1.55 + 2.8 * noise(vec2(p.x * .17, 11.)) + 1.5 * sin(p.x * .38);
  float bank = .46 + 2.2 * noise(vec2((p.x + ro.z * .24) * .23, 8.));
  ridge *= smoothstep(1., 24., abs(p.x));
  float y = p.y - ridge;
  float coast = (1. - smoothstep(.05, .58, abs(y))) * .69;
  coast = max(coast, (1. - smoothstep(.08, .46, abs(p.y - bank))) * .41);
  vec2 sun = p - vec2(0., -3. + rise * 8.5);
  float r = length(sun);
  float limb = 1. - smoothstep(.13, .53, abs(r - 5.35));
  float stripe = line(p.y * .58, .43);
  float disc = (1. - smoothstep(5.1, 5.4, r)) * (.28 + .55 * stripe + .14 * smoothstep(2., 9., p.y));
  float gold = max(limb, disc) * smoothstep(0., .4, p.y - max(ridge, bank));
  float glow = .32 * exp(-abs(r - 5.4) * .32) * step(0., y);
  return max(gold, max(glow, coast)) * rise;
}

// The final stretch draws a small star chart on the far side of the gate. The points are
// in world units on z=48, so the drawing grows with the flight and untraces on the way back.
float chart(vec3 ro, vec3 rd) {
  vec2 p = ro.xy + rd.xy * ((48. - ro.z) / rd.z) - uGate.xy;
  p.y -= 7.5 * smoothstep(.4, .77, uProgress);
  p.x *= .76;
  if (abs(p.x) > 12. || p.y < .6 || p.y > 11.) return 0.;
  const vec2 stars[7] = vec2[7](vec2(-9,6), vec2(-5.2,7.1), vec2(-2,5.5), vec2(.6,5.2),
                                vec2(3.3,2.2), vec2(7.7,3.6), vec2(8.8,7.8));
  float progress = smoothstep(.29, .67, uProgress) * 7.;
  float ink = 0.;
  for (int i = 0; i < 7; i++) {
    float t = progress - float(i);
    if (t < 0.) break;
    vec2 q = p - stars[i];
    vec2 ab = stars[i == 6 ? 3 : i + 1] - stars[i];
    float d = length(q - ab * clamp(dot(q, ab) / dot(ab, ab), 0., min(1., t)));
    ink = max(ink, .63 * (1. - smoothstep(.07, .32, d)));
    float span = .52 + .33 * cos(float(i) * 2.5);
    vec2 xy = abs(q);
    float flare = min(xy.x, xy.y) * 5. + max(xy.x, xy.y);
    ink = max(ink, (1. - smoothstep(span * .48, span * 1.8, flare)) * smoothstep(0., .4, t));
  }
  return ink;
}

void main() {
  vec2 uv = gl_FragCoord.xy / uGrid * 2.0 - 1.0;
  uv.x *= uAspect;
  vec3 ro = uCamera.xyz;
  vec3 rd = normalize(vec3(uv + uLook * vec2(${f(LOOK_PAN.x)}, ${f(LOOK_PAN.y)}) - vec2(0, uCamera.w), ${f(CAMERA.focal)}));
  vec2 name = lettering(uNameEye, rd);
  if (name.x > .05) {
    fragColor = vec4(name.x, 1, 5.0 / 8.0, name.y);
    return;
  }
  float distance = .08;
  float material = 0.;
  for (int i = 0; i < 80; i++) {
    vec3 sampleAt = ro + rd * distance;
    if (rd.y >= 0. && sampleAt.y > 2.6 && (sampleAt.z > 34. || sampleAt.y > 18.)) break;
    vec2 field = geometry(sampleAt);
    if (field.x < .0028 * distance) { material = field.y; break; }
    distance += max(field.x, .015);
    if (distance > FAR) break;
  }
  float light = 0.;
  float depth = exp(-distance * .017);
  if (material > .5) {
    vec3 p = ro + rd * distance;
    vec3 q = (p - uGate.xyz) / uGate.w;
    // A tetrahedral gradient needs only four samples.
    vec2 h = vec2(1., -1.) * (.009 + distance * .0005);
    vec3 n = normalize(h.xyy * geometry(p+h.xyy).x + h.yyx * geometry(p+h.yyx).x
                     + h.yxy * geometry(p+h.yxy).x + h.xxx * geometry(p+h.xxx).x);
    float diffuse = max(0., dot(n, LIGHT));
    float face = clamp(dot(n, -rd), 0., 1.);
    float edge = (1. - face) * (1. - face);
    if (material < 1.5) {
      float grid = max(line((p.x - 2.) * .2, .015 + distance * .0007), line(p.z * .2, .015 + distance * .0007));
      float contour = line(p.y * 2., .065);
      light = (.025 + diffuse * .23 + grid * .23 + contour * .13) * exp(-distance * .025);
      // First the centre line, then two lines of signal lights racing up the valley.
      float across = abs(p.x - uGate.x);
      float path = exp(-across * 12.);
      float wake = smoothstep(.085, .36, uProgress) * (1. - smoothstep(3., 10., p.z - uProgress * 62.));
      float lights = (1. - smoothstep(.09, .28, abs(across - 1.65))) * line((p.z + 1.) * .31, .38);
      float centre = (1. - smoothstep(.04, .17, across)) * line(p.z * .4, .36);
      float ripple = line(length(vec2(across, p.z - 12.)) * .26 + 1.8 * uProgress, .11);
      float pulse = smoothstep(.08, .22, uProgress) * (1. - smoothstep(.32, .5, uProgress));
      light += pulse * ripple * .43 * exp(-.052 * abs(p.z - 12.));
      float reflection = smoothstep(.44, .77, uProgress) * exp(-across * .43);
      light += reflection * (.24 + .64 * line(p.z * .41, .34)) * smoothstep(14., 30., p.z);
      light = max(light, (.72 * path + wake * (1.12 * lights + .74 * centre + .24 * grid)) * depth);
    } else if (material < 3.5) {
      float angle = atan(q.y, q.x);
      float r = length(q.xy);
      light = (.21 + diffuse * .52 + face * .16 + edge * .24) * depth;
      light += pow(max(0., dot(reflect(-LIGHT, n), -rd)), 14.) * .26;
      // As the path reaches the arch, light the ribs from the foot to the crown. The engraved
      // bands and the inner rail pick up the light in succession as the camera passes through.
      float arc = abs(angle - PI * .5);
      light += .19 * line(angle * (9. / PI), .29) * face;
      float sweep = smoothstep(.23, .64, uProgress);
      float front = cos(angle - PI * .5) - (sweep * 2.5 - 1.25);
      float lit = 1. - smoothstep(-.08, .08, front);
      float inset = step(5.23, r) * step(r, 5.76);
      light += .27 * exp(-abs(front) * 6.) + lit * (.09 + .34 * inset * line(q.z * 3., .31));
      if (material > 2.5) light += .32 * lit * line(arc * (9. / PI) - uProgress * 5., .38);
    } else {
      float marks = line(p.y * .6, .055);
      light = (.045 + diffuse * .26 + edge * .3 + marks * .14) * depth;
      float signal = smoothstep(.18, .4, uProgress);
      float cap = step(2.78, p.y) * step(abs(q.x), 5.) * step(24., p.z) * step(p.z, 28.);
      light += signal * (.48 * marks * step(.8, p.y) + .65 * cap + .45 * smoothstep(.68, .94, n.y));
    }
  } else {
    vec2 cell = floor(rd.xy / rd.z * vec2(175., 100.));
    light = step(.996, hash(cell)) * (.15 + hash(cell + 7.) * .3);
    depth = .22;
    if (uProgress > .29) {
      float star = max(chart(ro, rd), dawn(ro, rd));
      light = max(light, star);
      depth = max(depth, smoothstep(0., .45, star));
    }
  }
  // A pine stands on the ground at uPine, drawn as a few fixed marks. Its foot is projected through the same
  // camera, tilt and pointer pan as the rays and then snapped to a cell, so the marks stay on their patch of ground
  // as the view moves. This runs once per cell after the march, and only the pine's own columns read the terrain.
  float mark = 0.;
  float ahead = uPine.y - ro.z;
  if (ahead > .5) {
    float u = (uPine.x - ro.x) * ${f(CAMERA.focal)} / ahead - uLook.x * ${f(LOOK_PAN.x)};
    float ox = floor(gl_FragCoord.x) - floor((u / uAspect + 1.) * .5 * uGrid.x);
    if (abs(ox) < ${f(PINE_SIZE.cols / 2)}) {
      float rise = terrain(uPine) - ro.y;
      float v = rise * ${f(CAMERA.focal)} / ahead - uLook.y * ${f(LOOK_PAN.y)} + uCamera.w;
      float oy = floor(gl_FragCoord.y) - floor((v + 1.) * .5 * uGrid.y);
      if (oy > -.5 && oy < ${f(PINE_SIZE.rows - 0.5)}) {
        float glyph = PINE[int(oy) * ${PINE_SIZE.cols} + int(ox) + ${(PINE_SIZE.cols - 1) / 2}];
        float reach = length(vec3(uPine.x - ro.x, rise, ahead));
        // The cell keeps what the ray found when that is clearly nearer than the pine: a hill, a pillar or the arch.
        if (glyph > .5 && (material < .5 || distance > .88 * reach)) {
          mark = glyph;
          material = 6.;
          light = .3;
          depth = exp(-reach * .017);
        }
      }
    }
  }
  if (uProgress > .045 && ro.z < uGate.z) {
    float accent = dial(ro, rd, distance);
    if (accent > light) {
      material = 2.;
      light = accent;
      depth = .98;
    }
  }
  light *= 1. - veil;
  fragColor = vec4(light, depth, material / 8., material > 5.5 ? mark / 255. : 1.);
}`

/**
 * Glyph pass. uCell and uOffset are the cell size and the grid's margin in device pixels. uGlyphs is the length of
 * the brightness ramp, which fills the first cells of the atlas row, and uAtlasCells is the number of cells in the
 * whole row. The pointer uniforms are in device pixels with the origin at the bottom left:
 * uPointer is the centre of the pull, uPull its strength from 0 to 1, uPullRadius its scale, and uPullDepth how far
 * it moves the field at its peak. uPress is (x, y, reach, strength) and uPressPush how far a press moves the cells
 * nearest to it. uPineGlow runs from 0 to 1 as the pointer reaches the pine.
 */
export const GLYPHS = `#version 300 es
precision highp float;
out vec4 fragColor;
uniform sampler2D uScene;
uniform sampler2D uAtlas;
uniform vec2 uGrid;
uniform vec2 uCell;
uniform vec2 uOffset;
uniform float uGlyphs;
uniform float uAtlasCells;
uniform float uPineGlow;
uniform vec2 uPointer;
uniform float uPull;
uniform float uPullRadius;
uniform float uPullDepth;
uniform vec4 uPress;
uniform float uPressPush;
// The push is strongest at the press and fades to nothing at its reach.
vec2 pressShiftPx(vec2 at) {
  if (uPress.w == 0.) return vec2(0.);
  vec2 away = at - uPress.xy;
  float d = length(away);
  float reach = uPress.z;
  if (reach < 1.0 || d < 1.0 || d >= reach) return vec2(0.0);
  float push = (1.0 - d / reach) * uPress.w * uPressPush;
  // Capped so the cells nearest the press never sample from across its centre.
  return (away / d) * min(push, d * .8);
}
void main() {
  vec2 delta = (uPointer - gl_FragCoord.xy) / uPullRadius;
  float d2 = dot(delta, delta);
  float pull = uPull > 0. && d2 < 4. ? exp(-d2 * 1.5) * uPull : 0.;
  vec2 shift = delta * (pull * 2.86 * uPullDepth) + pressShiftPx(gl_FragCoord.xy);
  vec2 p = (gl_FragCoord.xy - uOffset - shift) / uCell;
  vec2 cell = floor(p);
  if (cell.x < 0.0 || cell.y < 0.0 || cell.x >= uGrid.x || cell.y >= uGrid.y) { fragColor = vec4(0); return; }
  vec4 scene = texelFetch(uScene, ivec2(cell), 0);
  float level = scene.r * (uGlyphs - 1.);
  if (level < .24) { fragColor = vec4(0); return; }
  float material = scene.b * 8.0;
  vec2 local = fract(p);
  // Use the two neighbouring marks only during a change of density.
  // This lets dim contours fade through the grid without blinking on/off.
  float lower = floor(level);
  float blend = smoothstep(.24, .76, fract(level));
  // A cell of the pine names its atlas cell in alpha, and shows that one mark whatever its brightness.
  if (material > 5.5) {
    lower = floor(scene.a * 255. + .5);
    blend = 0.;
  }
  vec2 inkUV = vec2((lower + local.x) / uAtlasCells, 1. - local.y);
  float alpha = texture(uAtlas, inkUV).a;
  if (blend > 0.) alpha = mix(alpha, texture(uAtlas, inkUV + vec2(1. / uAtlasCells, 0.)).a, blend);
  vec3 farTint = vec3(.35, .24, .12);
  vec3 nearTint = vec3(.98, .69, .32);
  vec3 tint = mix(farTint, nearTint, scene.g);
  float lift = .7 + .3 * scene.r;
  if (material > 1.5 && material < 3.5) tint = mix(tint, vec3(1.0, .87, .62), scene.r * .52);
  if (material > 5.5) {
    // The pine rests a little dimmer than the ground it stands on. Under the pointer it warms to the ivory of the
    // name's first line.
    tint = mix(tint * .8, vec3(.95, .9, .81), uPineGlow);
    lift = mix(lift, 1., uPineGlow);
  } else if (material > 4.5) {
    // The name's first line is ivory and its second amber.
    vec3 ink = scene.a > .5 ? vec3(.95, .9, .81) : vec3(.96, .74, .42);
    tint = mix(ink * .7, ink, scene.r);
    lift = .85 + .15 * scene.r;
  }
  fragColor = vec4(tint * lift * alpha, alpha);
}`
