// The finishing pass: thin ink lines where one surface ends in front of another, and nothing else laid over the
// picture. Lines come from the depth buffer, so they follow silhouettes and ridge crests and never the shading.
//
// The depth buffer stores a value that is linear across the screen for any flat surface. Its second difference is
// therefore zero on a plane, however steeply the plane recedes, and jumps where a nearer surface begins. Scaling
// that by the distance turns it into a relative step in depth, which is the same test near and far.
export const sketchFragmentShader = /* glsl */ `
uniform sampler2D inputBuffer;
uniform sampler2D depthBuffer;
uniform vec2 texelSize;
// Near plane, far plane, and line width in pixels.
uniform vec3 uLens;
uniform vec3 uInk;
varying vec2 vUv;

float stored(vec2 uv) { return texture2D(depthBuffer, uv).r; }

// The relative depth step around a pixel at a sampling radius, from four taps on a ring.
float stepAt(vec2 radius, float centre, float scale) {
  float sum = stored(vUv + vec2(radius.x, 0.)) + stored(vUv - vec2(radius.x, 0.))
            + stored(vUv + vec2(0., radius.y)) + stored(vUv - vec2(0., radius.y));
  return abs(sum - 4. * centre) * scale;
}

void main() {
  vec3 colour = texture2D(inputBuffer, vUv).rgb;
  float centre = stored(vUv);
  float near = uLens.x, far = uLens.y;
  float distance = near * far / (far - centre * (far - near));
  float scale = distance * (far - near) / (near * far);
  // Two radii give the line a soft edge without a second pass.
  vec2 radius = texelSize * uLens.z;
  float jump = .6 * stepAt(radius, centre, scale) + .4 * stepAt(radius * 1.7, centre, scale);
  float line = smoothstep(.05, .2, jump);
  // Lines thin out with distance and are gone before the far ranges, which stay as soft washes.
  float weight = .82 * (1. - smoothstep(35., 230., distance)) + .1;
  if (centre >= 1.) weight *= .75;
  colour = mix(colour, colour * uInk, line * weight);
  gl_FragColor = vec4(colour, 1.);
  #include <colorspace_fragment>
}
`
