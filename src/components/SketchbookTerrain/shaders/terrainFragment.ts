import { LOOK_GLSL } from '../look.ts'
import { WATER_LEVEL } from '../worlds.ts'

// Paints the ground from its height, steepness, wetness, and meadow mask, using the biome's colours. The same
// stage draws the valley and the land around it, so a slope keeps its material across the boundary.
export const terrainFragmentShader = /* glsl */ `
precision highp float;

varying vec3 vWorldPosition;
varying vec3 vNormal;
varying vec4 vField;
#ifdef CAMPUS
varying float vEdit;
#endif

uniform vec3 uShore;
uniform vec3 uGrass;
uniform vec3 uMeadow;
uniform vec3 uFloor;
uniform vec3 uDry;
uniform vec3 uRock;
uniform vec3 uRockAlt;
uniform vec3 uSnow;
uniform vec3 uMarsh;
uniform vec3 uShallows;
uniform vec3 uDeep;
// Snow line, rock line, and rock strata per unit of height.
uniform vec3 uLines;
#ifndef OUTER
uniform vec3 uBrush;
#ifdef CAMPUS
uniform sampler2D uLawn;
#endif
uniform sampler2D uShadows;
uniform float uWorldSize;
#endif
${LOOK_GLSL}

const float WATER = ${WATER_LEVEL.toFixed(2)};

void main() {
  vec3 smoothNormal = normalize(vNormal);
  vec3 face = normalize(cross(dFdx(vWorldPosition), dFdy(vWorldPosition)));
  vec3 n = normalize(mix(smoothNormal, face, .2));
  float steep = 1. - smoothNormal.y;
  float wet = vField.x;
  float meadow = vField.y;
  float h = vField.w;
  vec2 p = vWorldPosition.xz;
  // A slow wobble keeps the edges between materials from following the mesh.
  float wobble = .5 * sin(p.x * .83 + p.y * .61) + .3 * sin(p.y * 1.9 - p.x * 1.13) + .2 * sin(p.x * 3.1 + p.y * 2.3);
  // A broader drift moves the snow and rock lines, so they do not comb a steep face into stripes.
  float drift = .5 * sin(p.x * .21 + p.y * .13) + .5 * sin(p.y * .37 - p.x * .19);
  vec4 patches = texture2D(uNoise, p * .013);

  vec3 albedo = mix(uFloor, uGrass, smoothstep(.1, .46, meadow + (1. - wet) * .24 + wobble * .05));
  albedo = mix(albedo, uMeadow, smoothstep(.48, .8, meadow + wobble * .06));
  albedo = mix(albedo, uMarsh, wet * (1. - smoothstep(.6, 4.2, h)));
#ifdef CAMPUS
  // The mower follows the campus grid, alternating directions on each pass.
  float pass = dot(p, vec2(.966, .259)) * 1.4;
  albedo *= 1. + .044 * sin(pass) * meadow * (1. - smoothstep(.65, 2., fwidth(pass)));
#else
  albedo = mix(albedo, uDry, smoothstep(3.5, 9.5, h + wobble) * (1. - wet) * .62);
#endif
  // Sunnier and cooler patches break up large fields of one colour.
  albedo *= mix(vec3(.86, .9, .96), vec3(1.1, 1.06, .9), smoothstep(.3, .7, patches.g * .6 + patches.b * .4));
  // A gust front flattens the grass as it passes, which shows as a pale band that sweeps across the open ground.
  albedo *= 1. + .11 * gustFront(p) * smoothstep(.15, .6, meadow) * (1. - wet);

  // Bare rock on steep faces and above the rock line. Desert rock shows its strata.
  float rock = max(smoothstep(.19, .29, steep + wobble * .03), .85 * smoothstep(uLines.y, uLines.y + 5., h + drift * 2.2));
  float band = uLines.z > 0.
    ? smoothstep(.3, .42, abs(fract(h * uLines.z + wobble * .07) - .5))
    : .45 + .55 * smoothstep(.28, .62, steep + wobble * .05);
  albedo = mix(albedo, mix(uRockAlt, uRock, band), rock);

  // Snow settles on the gentler ground above the snow line.
  float snow = smoothstep(uLines.x - 1., uLines.x + 1.6, h + drift * 1.8 - steep * 14.);
  albedo = mix(albedo, uSnow, snow);

#ifdef CAMPUS
  // Mounds catch the light, hollows deepen to green. Fine grade lines appear only in a changed patch.
  float change = abs(vEdit);
  float edited = smoothstep(.015, .23, change);
  float steps = change * 2.4;
  float pen = 1. - smoothstep(.012, .025 + fwidth(steps), abs(fract(steps) - .5));
  albedo *= 1. + edited * (.46 * dot(n.xz, normalize(uSun.xz)) + .13 * vEdit);
  albedo = mix(albedo, albedo * vec3(.56, .85, .78), edited * step(vEdit, 0.) * (1. - snow));
  albedo *= 1. - .22 * pen * edited;
#endif

  float lap = .045 * sin(uTime * 1.25 + p.x * .9 + p.y * .7);
  float depth = WATER - h;
  albedo = mix(albedo, uShore, smoothstep(-.9, -.16, depth - wobble * .1) * (1. - snow) * (1. - rock * .7));

  float sunVisible = vField.z;
#ifndef OUTER
  sunVisible *= 1. - .8 * texture2D(uShadows, p / uWorldSize + .5).r;
#endif
  vec3 colour = sunlit(albedo, n, sunVisible) + firelight(albedo, vWorldPosition);

  // Wet sand at the waterline, a line of foam, then the bed under the water.
  if (depth > -.3) {
    colour *= 1. - .3 * smoothstep(-.26, -.03, depth + lap);
    vec3 light = uSkyLight * .62 + uSunLight * .5 * sunVisible;
    colour = mix(colour, mix(uShallows, uDeep, smoothstep(.1, 3.4, depth)) * light, smoothstep(-.02, .55, depth));
    float foam = 1. - smoothstep(.015, .075, abs(depth - .03 + lap));
    colour = mix(colour, light, foam * .66);
  }

  colour = aerial(colour, vWorldPosition);
#ifndef OUTER
  if (uBrush.z > 0.) {
    float edge = length(p - uBrush.xy) - uBrush.z;
    float width = max(.05, fwidth(edge));
    float ring = 1. - smoothstep(width, width * 2., abs(edge));
    float fill = .12;
#ifdef CAMPUS
    float turf = texture2D(uLawn, p * vec2(1., -1.) / uWorldSize + .5).r;
    ring *= smoothstep(.02, .35, turf);
    fill = .28 * turf;
#endif
    colour = mix(colour, vec3(1., .62, .2), fill * (1. - smoothstep(-width, width, edge)));
    colour = mix(colour, vec3(1., .86, .56), ring * .94);
  }
#endif
  gl_FragColor = vec4(colour, 1.0);
}
`
