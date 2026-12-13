/** The glyph ramp and the GLSL helpers that the composite pass and the stages' own shaders share. */

/**
 * The stages' glyph ramp, dark to bright. Index 0 is the empty cell. It has no horizontal strokes, because a run of
 * - or = across a photograph's mid-tones builds scanline rows instead of a picture.
 */
export const CHAPTER_RAMP = ' .·:;+*xoO#%@█'

/** GLSL float literal, so integers never land in float arithmetic as ints. */
export const glslFloat = (n: number) => (Number.isInteger(n) ? `${n}.0` : `${n}`)

/**
 * GLSL helpers for stage shaders. `lightness` approximates the sRGB curve on a linear colour, so ramp steps follow
 * perceived brightness instead of crowding every dark UI tone into the empty glyph. `glyphMask` reads an atlas
 * built by buildGlyphAtlas and uploaded without a vertical flip. `staggered` is one element's share of a transition
 * at progress t: an element at order o (0 to 1) fades over the band w, every element is 0 at t = 0 and 1 at t = 1,
 * and w must be above 0.
 */
export const GLSL_COMMON = /* glsl */ `
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float staggered(float o, float w, float t) { float start = clamp(o, 0.0, 1.0) * (1.0 - w); return smoothstep(start, start + w, t); }
vec2 hash22(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
float roundRect(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
float lightness(vec3 c) { return sqrt(max(dot(c, vec3(.2126, .7152, .0722)), 0.0)); }
vec3 lifted(vec3 c, float amount) { return mix(c, c / max(max(c.r, max(c.g, c.b)), 1e-3), amount); }
float glyphIndex(float level, float glyphs) { return floor(clamp(level, 0.0, 1.0) * (glyphs - 1.0) + .5); }
float glyphMask(sampler2D atlas, float glyphs, float index, vec2 local) {
  return index < .5 ? 0.0 : textureLod(atlas, vec2((index + local.x) / glyphs, 1.0 - local.y), 0.0).a;
}
`
