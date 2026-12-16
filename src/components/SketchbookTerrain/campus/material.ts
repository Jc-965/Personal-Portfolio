// The material of everything the campus builds: walls, roofs, street furniture, and the surfaces laid on the
// ground. It lights a face from the shared sun and sky like the land and the plants, and it draws windows, arcades,
// fins, and painted lines from two numbers per vertex, so a whole building is a few flat faces.
//
// Every vertex carries `tone`, its colour, `lit`, the baked sunlight that reaches it, and `pane`: a position on
// its face (x across in bays, y up in storeys) and the pattern to draw there.
import * as THREE from 'three'
import { LOOK_GLSL, look } from '../look.ts'

/** The patterns a face can carry. The numbers match the fragment stage below. */
export const PANE = {
  plain: 0,
  /** Tall windows in a regular grid, for the brick halls. */
  tall: 1,
  /** Bands of glass between piers, for the modern blocks. */
  ribbon: 2,
  /** Punched windows of many sizes, for the Gates and Hillman Centers. */
  punched: 3,
  /** A glass wall with mullions. */
  curtain: 4,
  /** Closely spaced vertical fins over glass, for Hunt Library. */
  fins: 5,
  /** An arcade at the ground with windows above, for the University Center. */
  arcade: 6,
  /** Small windows, for houses. */
  house: 7,
  /** Deep square windows in a concrete grid, for Wean Hall. */
  deep: 8,
  /** Lights that cycle through the colours, for the Pausch Bridge. */
  lights: 9,
  /** A lamp that glows at dusk. */
  lamp: 10,
  /** Open parking decks. */
  decks: 11,
  /** Dashes along x, for the centre line of a street. */
  dashes: 12,
  /** Stripes across x, for steps, railway sleepers, and the yard lines of a field. */
  stripes: 13,
  /** A glasshouse: panes in a white frame. */
  glasshouse: 14,
  /** Standing seams running up a metal roof. */
  metal: 15,
  /** Woven red, black and gold banners. */
  tartan: 16,
} as const

const float = (value: number) => value.toFixed(1)

const vertexShader = /* glsl */ `
attribute vec3 tone;
attribute vec3 pane;
attribute float lit;
varying vec3 vWorldPosition;
varying vec3 vTone;
varying vec3 vPane;
varying float vSun;
${LOOK_GLSL}
void main() {
  vec4 world = modelMatrix * vec4(position, 1.);
  vWorldPosition = world.xyz;
  vTone = tone;
  vPane = pane;
  vSun = lit * cloudShade(world.xz);
  gl_Position = projectionMatrix * viewMatrix * world;
}
`

const fragmentShader = /* glsl */ `
varying vec3 vWorldPosition;
varying vec3 vTone;
varying vec3 vPane;
varying float vSun;
// How much of the evening has come: 0 by day and 1 at dusk, when windows and lamps are lit.
uniform float uEvening;
// 1 when snow lies on every roof and ledge, and 0 otherwise.
uniform float uSnowy;
${LOOK_GLSL}

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
// 1 inside a box centred in the unit cell, with edges softened by one pixel.
float box(vec2 f, vec2 lo, vec2 hi, vec2 soft) {
  vec2 inside = smoothstep(lo - soft, lo + soft, f) * (1. - smoothstep(hi - soft, hi + soft, f));
  return inside.x * inside.y;
}

void main() {
  // The normal from the screen derivatives faces the camera whichever way a triangle is wound. Every visible face
  // of a closed building is an outer face, so this is the outward normal.
  vec3 n = normalize(cross(dFdx(vWorldPosition), dFdy(vWorldPosition)));
  float kind = floor(vPane.z + .5);
  vec2 uv = vPane.xy;
  vec2 cell = floor(uv);
  vec2 f = uv - cell;
  vec2 soft = clamp(fwidth(uv) * .75, vec2(.002), vec2(.5));
  // A pattern fades into its average tone once a bay is smaller than about two pixels.
  float sharp = 1. - smoothstep(.22, .5, max(soft.x, soft.y));
  vec3 albedo = vTone;
  float glass = 0.;
  float trim = 0.;
  float reveal = 0.;
  float detail = 1. - smoothstep(.045, .17, max(soft.x, soft.y));
  // 1 where the dark area is an opening into shade and not a pane of glass.
  float hollow = 0.;
  vec3 light = vec3(0.);

  if (kind == ${float(PANE.tall)}) {
    glass = box(f, vec2(.245, .21), vec2(.755, .81), soft) * step(0., uv.y);
    trim = box(f, vec2(.18, .15), vec2(.82, .88), soft) * step(0., uv.y);
    reveal = box(f, vec2(.215, .19), vec2(.785, .84), soft);
    // Cut stone sills, pale lintels and the shadow under the sill.
    albedo *= 1. - .34 * detail * box(f, vec2(.15, .11), vec2(.85, .155), soft);
    albedo *= 1. + .28 * detail * box(f, vec2(.15, .15), vec2(.85, .205), soft);
  } else if (kind == ${float(PANE.ribbon)}) {
    glass = box(f, vec2(.07, .34), vec2(.93, .8), soft) * step(0., uv.y);
  } else if (kind == ${float(PANE.punched)}) {
    // Every cell draws a window of its own size, and some cells stay blank.
    vec2 wide = floor(uv * vec2(.72, 1.));
    vec2 g = uv * vec2(.72, 1.) - wide;
    float pick = hash(wide + 7.);
    vec2 lo = vec2(.12 + .3 * hash(wide + 3.), .2 + .2 * pick);
    vec2 hi = vec2(lo.x + .2 + .5 * hash(wide + 11.), .86);
    glass = box(g, lo, min(hi, vec2(.92)), soft) * step(.18, pick) * step(0., uv.y);
    // The folded zinc skin floats above the glazed lower levels.
    vec2 seams = abs(fract(vec2(uv.x + uv.y, uv.x - uv.y) * 2.) - .5);
    albedo *= 1. - .24 * detail * (1. - smoothstep(.01, .065, min(seams.x, seams.y)));
    reveal = box(g, lo - .045, min(hi, vec2(.92)) + .045, soft) * step(.18, pick);
    if (uv.y < 4.) {
      glass = box(f, vec2(.06, .14), vec2(.94, .91), soft) * step(0., uv.y);
      albedo *= .6;
    }
    cell = wide;
  } else if (kind == ${float(PANE.curtain)}) {
    glass = box(f, vec2(.05, .06), vec2(.95, .9), soft) * step(0., uv.y);
    trim = 1. - glass;
  } else if (kind == ${float(PANE.fins)}) {
    glass = box(f, vec2(.015, .04), vec2(.985, .93), soft);
    albedo *= .53;
  } else if (kind == ${float(PANE.arcade)}) {
    if (uv.y < 1.) {
      // A round-headed opening in each bay: straight sides up to the springing, then half an ellipse.
      float reach = length(vec2((f.x - .5) / .34, max(0., uv.y - .5) / .36));
      glass = (1. - smoothstep(1. - soft.x * 3., 1. + soft.x * 3., reach)) * step(0., uv.y);
      hollow = 1.;
    } else {
      glass = box(f, vec2(.3, .22), vec2(.7, .78), soft);
    }
  } else if (kind == ${float(PANE.house)}) {
    glass = box(f, vec2(.3, .3), vec2(.68, .74), soft) * step(.2, hash(cell + 5.)) * step(0., uv.y);
    trim = box(f, vec2(.25, .25), vec2(.73, .79), soft) * step(.2, hash(cell + 5.)) * step(0., uv.y);
  } else if (kind == ${float(PANE.deep)}) {
    glass = box(f, vec2(.13, .26), vec2(.87, .79), soft) * step(0., uv.y);
    reveal = box(f, vec2(.06, .22), vec2(.94, .88), soft);
    albedo *= 1. - .12 * box(f, vec2(.0, .9), vec2(1., 1.01), soft);
  } else if (kind == ${float(PANE.decks)}) {
    glass = box(f, vec2(-.01, .42), vec2(1.01, .92), soft) * step(0., uv.y);
    hollow = 1.;
  } else if (kind == ${float(PANE.glasshouse)}) {
    glass = box(f, vec2(.08, .08), vec2(.92, .92), soft);
    trim = 1. - glass;
  } else if (kind == ${float(PANE.metal)}) {
    albedo *= 1. - (.19 * sharp) * (1. - smoothstep(.018, .065 + soft.x, abs(f.x - .5)));
  } else if (kind == ${float(PANE.tartan)}) {
    vec2 thread = abs(fract(uv * vec2(2., 4.)) - .5);
    float band = min(thread.x, thread.y);
    albedo = mix(albedo, vec3(.012, .045, .055), .85 * (1. - smoothstep(.12, .17, band)));
    albedo += vec3(.8, .59, .26) * (1. - smoothstep(.008, .035, band)) * detail;
  } else if (kind == ${float(PANE.dashes)}) {
    if (f.x > .5) discard;
  } else if (kind == ${float(PANE.stripes)}) {
    albedo *= mix(1., .8, step(.5, f.x) * sharp);
  } else if (kind == ${float(PANE.lights)}) {
    // A band of colour that travels along the bridge.
    float hue = floor(uv.x * 2.) * .033 - uTime * .045;
    vec3 rainbow = .55 + .45 * cos(6.2832 * (hue + vec3(0., .33, .67)));
    float gap = smoothstep(.01, .09, fract(uv.x * 2.));
    light = rainbow * mix(.11, 1.4, uEvening) * gap;
    albedo = mix(albedo, rainbow, .93) * (.45 + .55 * gap);
  } else if (kind == ${float(PANE.lamp)}) {
    light = vec3(1., .82, .5) * 1.6 * uEvening;
    albedo = mix(albedo, vec3(1., .95, .8), .5);
  }

  if (kind > 0. && kind <= 8.) {
    albedo = mix(albedo, albedo * 1.24 + .07, trim * sharp);
    albedo *= 1. - .63 * reveal * sharp * step(0., uv.y);
    // Contact shade at grade, and a stronger shadow at the head of each recessed window.
    albedo *= .67 + .33 * smoothstep(-.1, .65, uv.y);
    albedo *= 1. - .1 * sharp * smoothstep(.77, 1., f.y);
  }
  // Snow lies on whatever faces the sky.
  albedo = mix(albedo, vec3(.9, .93, .96), uSnowy * smoothstep(.6, .85, n.y));
  vec3 colour = sunlit(albedo, n, vSun);
  if (glass > 0.) {
    // Glass shows the sky by day. At dusk some rooms are lit, and each window keeps its choice.
    vec3 view = normalize(vWorldPosition - cameraPosition);
    vec3 reflected = reflect(view, n);
    float shade = hash(cell + 2.);
    float sky = smoothstep(-.19, .42, reflected.y + .09 * f.y);
    vec3 pane = mix(vec3(.023, .047, .077) * (uSkyLight + .38), skyGradient(reflected),
      .045 + sky * .29 + shade * .082);
    pane *= vec3(.77, .96, 1.08) * (1. - .46 * smoothstep(.61, .85, f.y));
    // Transoms and mullions disappear smoothly as a bay recedes.
    float frame = 1. - smoothstep(.014, .029 + soft.x, abs(f.x - .5));
    frame = max(frame, 1. - smoothstep(.012, .023 + soft.y, abs(f.y - .62)));
    if (kind == ${float(PANE.punched)} && uv.y >= 4.) frame = 0.;
    if (hollow > 0.) pane = albedo * (.08 + .21 * f.y) * (uSkyLight + .1);
    float room = (1. - hollow) * step(hash(cell + 19.), .5 * uEvening);
    pane = mix(pane, vec3(1., .78, .46) * (1.05 + .25 * hash(cell + 2.)), room);
    pane = mix(pane, colour * .64, frame * detail * .83 * (1. - hollow));
    colour = mix(colour, pane, glass * mix(.31, 1., sharp));
  }
  colour += light;
  gl_FragColor = vec4(aerial(colour, vWorldPosition), 1.);
}
`

/**
 * Build the material. With `ground`, it is for the surfaces laid on the land: they leave the depth buffer alone,
 * so the ink pass draws no line around a path, and a depth offset keeps them in front of the land under them.
 * With `snowy`, every face that looks at the sky is white.
 */
export function campusMaterial(ground = false, snowy = false) {
  const { uniforms, atmosphere } = look()
  return new THREE.ShaderMaterial({
    uniforms: {
      ...uniforms,
      uEvening: { value: { golden: .3, morning: 0, dusk: 1 }[atmosphere.mood] },
      uSnowy: { value: snowy ? 1 : 0 },
    },
    vertexShader,
    fragmentShader,
    side: THREE.DoubleSide,
    depthWrite: !ground,
    polygonOffset: ground,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -6,
  })
}
