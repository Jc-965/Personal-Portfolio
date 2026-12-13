// Fragment shader of the pencil-on-paper pass, written as a postprocessing Effect. The library supplies
// inputBuffer and calls mainImage. uResolution is the drawing buffer size in pixels.
export const sketchFragmentShader = /* glsl */ `
precision highp float;

uniform float uTime;
uniform vec2 uResolution;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash(i);
  float b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0));
  float d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

// Sobel edge strength on luminance at three sample spacings. Taking the maximum keeps thin and thick outlines.
float detectEdge(vec2 uv, vec2 texel) {
  float edge = 0.0;

  for (float s = 1.0; s <= 2.5; s += 0.75) {
    vec2 t = texel * s;
    float tl = dot(texture2D(inputBuffer, uv + vec2(-t.x, t.y)).rgb, vec3(0.299, 0.587, 0.114));
    float t0 = dot(texture2D(inputBuffer, uv + vec2(0.0, t.y)).rgb, vec3(0.299, 0.587, 0.114));
    float tr = dot(texture2D(inputBuffer, uv + vec2(t.x, t.y)).rgb, vec3(0.299, 0.587, 0.114));
    float ml = dot(texture2D(inputBuffer, uv + vec2(-t.x, 0.0)).rgb, vec3(0.299, 0.587, 0.114));
    float mr = dot(texture2D(inputBuffer, uv + vec2(t.x, 0.0)).rgb, vec3(0.299, 0.587, 0.114));
    float bl = dot(texture2D(inputBuffer, uv + vec2(-t.x, -t.y)).rgb, vec3(0.299, 0.587, 0.114));
    float b0 = dot(texture2D(inputBuffer, uv + vec2(0.0, -t.y)).rgb, vec3(0.299, 0.587, 0.114));
    float br = dot(texture2D(inputBuffer, uv + vec2(t.x, -t.y)).rgb, vec3(0.299, 0.587, 0.114));
    float gx = -tl - 2.0*ml - bl + tr + 2.0*mr + br;
    float gy = -tl - 2.0*t0 - tr + bl + 2.0*b0 + br;
    edge = max(edge, sqrt(gx*gx + gy*gy));
  }
  return edge;
}

void mainImage(in vec4 inputColor, in vec2 uv, out vec4 outputColor) {
  vec2 texel = 1.0 / uResolution;
  vec4 sceneColor = texture2D(inputBuffer, uv);

  // Pencil outlines. Slow noise shifts the sample point so the lines waver.
  float wobble = vnoise(uv * 18.0 + uTime * 0.08) * 0.004;
  float edge = detectEdge(uv + wobble, texel);

  float edgeLine = smoothstep(0.06, 0.15, edge);
  // Vary the line weight along its length.
  float thicknessVar = 0.6 + vnoise(uv * 40.0 + uTime * 0.05) * 0.6;
  edgeLine *= thicknessVar;
  edgeLine = clamp(edgeLine, 0.0, 1.0);

  // Paper: grain, fibres in both directions, and faint diagonal creases.
  vec3 paper = vec3(0.94, 0.91, 0.85);
  float grain = vnoise(uv * 400.0) * 0.018;
  paper -= grain;
  float fiber = vnoise(uv * vec2(600.0, 80.0)) * 0.008;
  float fiber2 = vnoise(uv * vec2(100.0, 550.0)) * 0.006;
  float creaseA = smoothstep(0.47, 0.53, sin((uv.x * 12.0 + uv.y * 1.8) + vnoise(uv * 14.0) * 1.5)) * 0.015;
  paper -= fiber;
  paper -= fiber2;
  paper -= creaseA;

  // Coloured pencil fill: the scene colour, more saturated and lifted toward white.
  float lum = dot(sceneColor.rgb, vec3(0.299, 0.587, 0.114));
  vec3 saturated = mix(vec3(lum), sceneColor.rgb, 1.24);
  vec3 pencilFill = saturated * 0.9 + 0.1;

  // Two hatching directions in screen pixels, bent by noise. Darker areas get more of it.
  vec2 screenPx = uv * uResolution;
  float hatch1 = sin((screenPx.x * 0.8 + screenPx.y * 0.6) * 0.25 + vnoise(uv * 8.0) * 4.0);
  hatch1 = smoothstep(-0.2, 0.2, hatch1);
  float hatch2 = sin((screenPx.x * -0.3 + screenPx.y * 0.9) * 0.3 + vnoise(uv * 12.0) * 3.0);
  hatch2 = smoothstep(-0.3, 0.3, hatch2);

  float darkness = 1.0 - lum;
  float hatchAmount = darkness * 0.12;
  pencilFill = mix(pencilFill, pencilFill * 0.88, hatch1 * hatchAmount);
  pencilFill = mix(pencilFill, pencilFill * 0.92, hatch2 * hatchAmount * 0.5);

  // Bright, edge-free areas blend toward tinted paper. Mist, water blues, and summit whites keep some scene
  // colour so the distance does not flatten to paper white.
  float isBackground = smoothstep(0.66, 0.94, lum) * (1.0 - smoothstep(0.0, 0.18, edge));
  float waterBias = smoothstep(0.03, 0.18, sceneColor.b - max(sceneColor.r, sceneColor.g) * 0.9);
  float snowBias = smoothstep(0.8, 0.96, min(sceneColor.r, min(sceneColor.g, sceneColor.b)));
  vec3 skyPaperTint = mix(paper, vec3(0.84, 0.89, 0.9), 0.42);
  vec3 skyPaper = mix(skyPaperTint, sceneColor.rgb, 0.84);
  vec3 result = mix(pencilFill, skyPaper, isBackground * 0.34);
  result = mix(result, sceneColor.rgb, isBackground * 0.08 + waterBias * 0.12 + snowBias * 0.08);
  result = mix(result, result * vec3(0.985, 1.0, 1.02), smoothstep(0.56, 0.92, lum) * 0.14);

  vec3 inkColor = vec3(0.18, 0.15, 0.12);
  result = mix(result, inkColor, edgeLine * 0.66);

  // Vignette
  vec2 vigUv = uv * (1.0 - uv);
  float vig = pow(vigUv.x * vigUv.y * 16.0, 0.08);
  result = mix(result, result * vig, 0.28);

  outputColor = vec4(result, 1.0);
}
`
