/**
 * Animation state of the sky and the maths behind it. Everything here changes
 * what is drawn and never a star's stored coordinates. drawSky.ts paints from
 * this state, and the component updates it from input and realtime events.
 */
import { getMotionKey, isVisitStar, type Star } from './star.ts'

/** A tween of a star's drawn position. The star's data already holds the destination. */
export type StarMotion = {
  fromX: number
  fromY: number
  toX: number
  toY: number
  startedAt: number
  duration: number
  /** Emit a pulse when the tween ends. Set only for the visitor's own glide. */
  landPulse?: boolean
}

/**
 * The visitor's star flying in to its place, drawn by EntranceFlightOverlay.
 * The start point is in viewport pixels.
 */
export type EntranceFlight = {
  motionKey: string
  fromX: number
  fromY: number
  /** 0 until the overlay loop stamps it on its first frame. */
  startedAt: number
  duration: number
}

type Spark = {
  angle: number
  speed: number
  size: number
}

export type SkyEffect = {
  kind: 'shockwave' | 'pulse' | 'pop'
  /** Centre, as a fraction of the sky's width and height. */
  x: number
  y: number
  color: string
  startedAt: number
  duration: number
  maxRadius: number
  sparks?: Spark[]
}

/** An effect evaluated for one frame, in canvas pixels. */
export type ActiveWave = {
  effect: SkyEffect
  /** Progress through the effect, from 0 to 1. */
  t: number
  /** Radius the wavefront has reached. */
  front: number
  cx: number
  cy: number
  push: number
  width: number
  strength: number
}

type TrailPoint = { x: number; y: number; time: number }

export interface SkyScene {
  /**
   * The star this page placed, set whenever the star list holds it. Drawn with
   * a ring, and the only star that responds to input.
   */
  visitStar: Star | null
  hovered: Star | null
  dragging: boolean
  /** The visit star exists but stays hidden until the sky scrolls into view and its flight starts. */
  awaitingEntrance: boolean
  flight: EntranceFlight | null
  /** Running position tweens, by motion key. */
  motions: Map<string, StarMotion>
  /** When each remote star last moved, which sets the length of its next tween. */
  remoteUpdateAt: Map<string, number>
  /** Recent drawn positions of stars that are moving, by motion key, in canvas pixels. */
  trails: Map<string, TrailPoint[]>
  effects: SkyEffect[]
  reducedMotion: boolean
}

// maxRadius is the wavefront's final reach in pixels. The shockwave's reach
// comes from the canvas diagonal at draw time, so its value here is unused.
const EFFECT_PRESETS: Record<SkyEffect['kind'], { duration: number; maxRadius: number }> = {
  shockwave: { duration: 1100, maxRadius: 0 },
  pulse: { duration: 500, maxRadius: 150 },
  pop: { duration: 520, maxRadius: 120 },
}

// How far each wave pushes nearby stars and how wide its front is, in pixels.
// The push applies to drawn positions only, as a function of position and
// time. No ring is drawn: a wave shows as the displacement of the stars and
// the links between them.
const WAVE_PHYSICS: Record<SkyEffect['kind'], { push: number; width: number }> = {
  shockwave: { push: 55, width: 150 },
  pulse: { push: 14, width: 70 },
  pop: { push: 8, width: 60 },
}

// A remote move is tweened over the time since that star's previous update,
// clamped to this range so sparse updates do not crawl and bursts do not jump.
// A star's first update uses the maximum.
const REMOTE_MOVE_MIN_MS = 90
const REMOTE_MOVE_MAX_MS = 320

// How long a trail point stays behind a moving star, and how many points a
// trail keeps.
export const TRAIL_LIFETIME_MS = 380
export const TRAIL_MAX_POINTS = 10

const HOVER_RADIUS_PX = 18
const MEGA_HOVER_RADIUS_PX = 28

export function createSkyScene(): SkyScene {
  return {
    visitStar: null,
    hovered: null,
    dragging: false,
    awaitingEntrance: false,
    flight: null,
    motions: new Map(),
    remoteUpdateAt: new Map(),
    trails: new Map(),
    effects: [],
    reducedMotion:
      typeof window !== 'undefined' &&
      (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false),
  }
}

export function getMotionPosition(motion: StarMotion, now: number) {
  const progress = Math.min(1, Math.max(0, (now - motion.startedAt) / motion.duration))
  // Smoothstep, so chained remote updates start and stop without a jerk.
  const eased = progress * progress * (3 - 2 * progress)
  return {
    x: motion.fromX + (motion.toX - motion.fromX) * eased,
    y: motion.fromY + (motion.toY - motion.fromY) * eased,
    active: progress < 1,
  }
}

/**
 * Where a star is drawn at `now`: partway along its tween when it has one,
 * otherwise its data position. Hit tests use this so a star can be grabbed or
 * hovered while it is gliding.
 */
export function getRenderPosition(scene: SkyScene, star: Star, now: number): { x: number; y: number } {
  const motionKey = getMotionKey(star)
  const motion = motionKey ? scene.motions.get(motionKey) : null
  return motion ? getMotionPosition(motion, now) : { x: star.x, y: star.y }
}

/**
 * The first star under a pointer position, given as a fraction of the sky's
 * size. The visit star cannot be hit before its entrance flight has landed.
 */
export function findStarAt(
  stars: Star[],
  scene: SkyScene,
  pointerX: number,
  pointerY: number,
  width: number,
  height: number,
  now: number,
): Star | null {
  const visitStarHidden = scene.awaitingEntrance || scene.flight !== null
  for (const star of stars) {
    if (visitStarHidden && isVisitStar(star, scene.visitStar)) continue
    const point = getRenderPosition(scene, star, now)
    const dx = (point.x - pointerX) * width
    const dy = (point.y - pointerY) * height
    if (Math.hypot(dx, dy) < (star.isMega ? MEGA_HOVER_RADIUS_PX : HOVER_RADIUS_PX)) return star
  }
  return null
}

/** Tween a remote star from where it is drawn now to its new position. */
export function startRemoteMotion(
  scene: SkyScene,
  key: string,
  previous: Star,
  next: Star,
  now: number,
): void {
  if (scene.reducedMotion) return
  const lastUpdateAt = scene.remoteUpdateAt.get(key)
  scene.remoteUpdateAt.set(key, now)
  const gap = lastUpdateAt == null ? REMOTE_MOVE_MAX_MS : now - lastUpdateAt
  const duration = Math.min(REMOTE_MOVE_MAX_MS, Math.max(REMOTE_MOVE_MIN_MS, gap))
  const activeMotion = scene.motions.get(key)
  const from = activeMotion
    ? getMotionPosition(activeMotion, now)
    : { x: previous.x, y: previous.y }
  scene.motions.set(key, {
    fromX: from.x,
    fromY: from.y,
    toX: next.x,
    toY: next.y,
    startedAt: now,
    duration,
  })
}

/**
 * Move a running flight or glide to a new motion key. The optimistic star
 * animates under the page's visit id, and this keeps the animation going when
 * the server assigns its database key.
 */
export function migrateMotionIdentity(scene: SkyScene, fromKey: string, toKey: string): void {
  if (fromKey === toKey) return
  if (scene.flight?.motionKey === fromKey) scene.flight.motionKey = toKey
  const motion = scene.motions.get(fromKey)
  if (motion) {
    scene.motions.delete(fromKey)
    scene.motions.set(toKey, motion)
  }
}

export function clearStarAnimation(scene: SkyScene, key: string): void {
  scene.motions.delete(key)
  scene.remoteUpdateAt.delete(key)
  scene.trails.delete(key)
}

/**
 * Queue an effect at a star position. This does not schedule a paint: drawSky
 * calls it mid-frame when a glide lands and keeps its loop running while
 * effects remain, so every other caller requests a paint itself.
 */
export function pushEffect(
  scene: SkyScene,
  kind: SkyEffect['kind'],
  x: number,
  y: number,
  color: string,
): void {
  if (scene.reducedMotion) return
  // Only the landing shockwave throws sparks.
  const sparks = kind === 'shockwave'
    ? Array.from({ length: 14 }, () => ({
        angle: Math.random() * Math.PI * 2,
        speed: 55 + Math.random() * 95,
        size: 1 + Math.random() * 1.4,
      }))
    : undefined
  scene.effects.push({
    kind,
    x,
    y,
    color,
    startedAt: performance.now(),
    sparks,
    ...EFFECT_PRESETS[kind],
  })
}

/** Drop finished effects and evaluate the rest at `now` for a canvas of the given size. */
export function advanceEffects(
  scene: SkyScene,
  now: number,
  width: number,
  height: number,
): ActiveWave[] {
  const activeWaves: ActiveWave[] = []
  if (scene.effects.length === 0) return activeWaves

  const remaining: SkyEffect[] = []
  for (const effect of scene.effects) {
    // An effect queued with performance.now() after this frame's timestamp starts a little in the future. Clamp so
    // it draws its first frame instead of a negative radius, which createRadialGradient rejects.
    const t = Math.max(0, (now - effect.startedAt) / effect.duration)
    if (t >= 1) continue
    remaining.push(effect)
    const eased = 1 - Math.pow(1 - t, 3)
    const waveRadius = effect.kind === 'shockwave'
      ? Math.hypot(width, height) * 0.55
      : effect.maxRadius
    const physics = WAVE_PHYSICS[effect.kind]
    activeWaves.push({
      effect,
      t,
      front: waveRadius * eased,
      cx: effect.x * width,
      cy: effect.y * height,
      push: physics.push,
      width: physics.width,
      strength: Math.pow(1 - t, 1.5),
    })
  }
  scene.effects = remaining
  return activeWaves
}

/**
 * Offset of a canvas point under the active waves. Each wave pushes outward
 * with a Gaussian centred on its front, so a star moves as the front arrives
 * and is back in place once it has passed.
 */
export function waveDisplacement(
  activeWaves: ActiveWave[],
  px: number,
  py: number,
): { dx: number; dy: number } {
  let dx = 0
  let dy = 0
  for (const wave of activeWaves) {
    const distX = px - wave.cx
    const distY = py - wave.cy
    const distance = Math.hypot(distX, distY)
    if (distance < 4) continue
    const offset = (distance - wave.front) / wave.width
    const magnitude = wave.push * Math.exp(-offset * offset) * wave.strength
    if (magnitude < 0.05) continue
    dx += (distX / distance) * magnitude
    dy += (distY / distance) * magnitude
  }
  return { dx, dy }
}

// Ease-out with a 2.2 exponent. It decelerates later than a cubic, so the
// star still has visible speed just before it lands.
function easeOutImpact(t: number): number {
  const clamped = Math.min(1, Math.max(0, t))
  return 1 - Math.pow(1 - clamped, 2.2)
}

/**
 * Control point of the entrance flight's quadratic Bezier: the midpoint of the
 * straight path, pushed sideways so the star arcs in. The push is capped so
 * the arc cannot fold back on itself across an unusually large viewport.
 */
export function flightControlPoint(
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
): { x: number; y: number } {
  const dx = toX - fromX
  const dy = toY - fromY
  const travel = Math.hypot(dx, dy) || 1
  const bow = Math.min(280, travel * 0.18)
  return {
    x: (fromX + toX) / 2 + (dy / travel) * bow,
    y: (fromY + toY) / 2 - (dx / travel) * bow,
  }
}

/** Position on the entrance flight at progress `t`, from 0 at the start point to 1 at the landing. */
export function flightPoint(
  flight: EntranceFlight,
  control: { x: number; y: number },
  toX: number,
  toY: number,
  t: number,
): { x: number; y: number } {
  const eased = easeOutImpact(t)
  const inv = 1 - eased
  return {
    x: inv * inv * flight.fromX + 2 * inv * eased * control.x + eased * eased * toX,
    y: inv * inv * flight.fromY + 2 * inv * eased * control.y + eased * eased * toY,
  }
}
