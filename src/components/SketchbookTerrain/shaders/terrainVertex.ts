import { LOOK_GLSL } from '../look.ts'
import { WATER_LEVEL } from '../worlds.ts'

// One vertex stage for the sculptable valley and, with OUTER defined, for the fixed land around it. The valley
// reads its height from the baked grid plus the brush texture. The outer land arrives as world-space vertices.
export const terrainVertexShader = /* glsl */ `
attribute vec4 field;
#ifndef OUTER
attribute vec2 slope;
attribute float shade;
uniform sampler2D uDeformationMap;
uniform float uDeformStrength;
uniform float uWorldSize;
#endif
varying vec3 vWorldPosition;
varying vec3 vNormal;
// Wetness, meadow, how much sun reaches the vertex, and the height of the surface.
varying vec4 vField;
#ifdef CAMPUS
varying float vEdit;
#endif
${LOOK_GLSL}

// Ground that rests within a few centimetres of the water level has the same depth as the water sheet, and the
// two then win the depth test in patches that change with every camera move. The surface is drawn clear of that
// band: just above the water or just below it. This holds for sculpted ground as well as for the baked land.
const float WATER = ${WATER_LEVEL.toFixed(2)};
const float WATER_CLEARANCE = .035;
float clearOfWater(float h) {
  float above = h - WATER;
  return abs(above) < WATER_CLEARANCE ? WATER + (above < 0. ? -WATER_CLEARANCE : WATER_CLEARANCE) : h;
}

void main() {
#ifdef OUTER
  float h = clearOfWater(position.y);
  vec4 world = vec4(position.x, h, position.z, 1.);
  vNormal = normal;
  float sunVisible = 1.;
#else
  ivec2 last = textureSize(uDeformationMap, 0) - 1;
  ivec2 cell = ivec2(uv * vec2(last));
  ivec2 lo = max(cell - 1, ivec2(0)), hi = min(cell + 1, last);
  vec2 brush = vec2(
    texelFetch(uDeformationMap, ivec2(hi.x, cell.y), 0).r - texelFetch(uDeformationMap, ivec2(lo.x, cell.y), 0).r,
    texelFetch(uDeformationMap, ivec2(cell.x, lo.y), 0).r - texelFetch(uDeformationMap, ivec2(cell.x, hi.y), 0).r
  ) * uDeformStrength * vec2(last) / (uWorldSize * vec2(hi - lo));
  vNormal = vec3(-slope.x - brush.x, 1., -slope.y - brush.y);
  // Match the bilinear CPU sampler without requiring float texture filtering.
  vec2 pixel = clamp(uv * vec2(last + 1) - .5, vec2(0), vec2(last));
  ivec2 a = min(ivec2(pixel), last - 1);
  vec2 w = pixel - vec2(a);
  float h = field.x + uDeformStrength * mix(
    mix(texelFetch(uDeformationMap, a, 0).r, texelFetch(uDeformationMap, a + ivec2(1, 0), 0).r, w.x),
    mix(texelFetch(uDeformationMap, a + ivec2(0, 1), 0).r, texelFetch(uDeformationMap, a + 1, 0).r, w.x), w.y);
  // Feather edits at the outermost strip so the perimeter shared with the outer land never opens a crack.
  h = mix(h, field.x, smoothstep(uWorldSize*.5-6., uWorldSize*.5, max(abs(position.x), abs(position.y))));
#ifdef CAMPUS
  vEdit = h - field.x;
#endif
  h = clearOfWater(h);
  vec4 world = modelMatrix * vec4(position.xy, h, 1.);
  float sunVisible = shade;
#endif
  vWorldPosition = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
  float wet = clamp(field.y * .8 + field.z * .54 - smoothstep(6., 14., h) * .18, 0., 1.);
  vField = vec4(wet, field.w, sunVisible * cloudShade(world.xz), h);
}
`
