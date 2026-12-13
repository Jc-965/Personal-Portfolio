import { getMotionKey, isVisitStar, type Star } from './star.ts'
import {
  TRAIL_LIFETIME_MS,
  TRAIL_MAX_POINTS,
  advanceEffects,
  flightControlPoint,
  flightPoint,
  getMotionPosition,
  pushEffect,
  waveDisplacement,
  type EntranceFlight,
  type SkyScene,
} from './skyScene.ts'
import { getStarLook, getStarSprite } from './starSprites.ts'

// Cell size of the grid used to find links. It must be at least the longest
// link (180 px, to a mega star) so that checking neighbouring cells is enough.
const CONNECTION_CELL_SIZE = 180

/** How far above its star the tooltip is placed, in pixels. */
export const TOOLTIP_LIFT_PX = 45

/**
 * Paint one frame of the sky in CSS pixels. Returns true while something is
 * still animating, which tells the caller to schedule another frame. Painting
 * also advances the scene: finished tweens and effects are dropped, a landed
 * glide queues its pulse, and expired trail points are removed.
 */
export function drawSky(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  now: number,
  stars: Star[],
  scene: SkyScene,
  tooltip: HTMLElement | null,
): boolean {
  ctx.clearRect(0, 0, w, h)

  // Background grid.
  ctx.strokeStyle = 'rgba(0, 255, 255, 0.04)'
  ctx.lineWidth = 0.5
  for (let x = 0; x < w; x += 50) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke()
  }
  for (let y = 0; y < h; y += 50) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke()
  }

  const flight = scene.flight
  const awaitingEntrance = scene.awaitingEntrance
  const visitStar = scene.visitStar

  let hasActiveMotion = false

  // Waves come first because they displace the star positions computed below,
  // and the links are drawn between the displaced positions.
  const activeWaves = advanceEffects(scene, now, w, h)

  const starPoints = stars.map((star, index) => {
    const motionKey = getMotionKey(star)
    const isOwn = isVisitStar(star, visitStar)

    // The visit star is not drawn here until its entrance flight lands. Before
    // that it is waiting for the sky to scroll into view or flying on the
    // overlay canvas.
    if ((isOwn && awaitingEntrance) || (flight && motionKey === flight.motionKey)) {
      return { star, index, motionKey, x: star.x * w, y: star.y * h, hidden: true }
    }

    const motion = motionKey ? scene.motions.get(motionKey) : null
    const point = motion
      ? getMotionPosition(motion, now)
      : { x: star.x, y: star.y, active: false }

    if (motion && point.active) {
      hasActiveMotion = true
    } else if (motion && motionKey) {
      scene.motions.delete(motionKey)
      if (motion.landPulse) pushEffect(scene, 'pulse', motion.toX, motion.toY, star.color)
    }

    const basePx = point.x * w
    const basePy = point.y * h

    // Trails record the position before wave displacement, so a shockwave that
    // moves every star does not start a trail on each of them.
    const isMoving = Boolean(motion && point.active) || (isOwn && scene.dragging)
    if (!scene.reducedMotion && motionKey && isMoving) {
      const trails = scene.trails
      let history = trails.get(motionKey)
      const last = history?.[history.length - 1]
      if (!last || Math.hypot(basePx - last.x, basePy - last.y) > 2) {
        if (!history) {
          history = []
          trails.set(motionKey, history)
        }
        history.push({ x: basePx, y: basePy, time: now })
        if (history.length > TRAIL_MAX_POINTS) history.shift()
      }
    }

    let px = basePx
    let py = basePy
    if (activeWaves.length > 0) {
      const wave = waveDisplacement(activeWaves, px, py)
      px += wave.dx
      py += wave.dy
    }

    return {
      star,
      index,
      motionKey,
      x: px,
      y: py,
      hidden: false,
    }
  })
  const connectionGrid = new Map<string, typeof starPoints>()

  starPoints.forEach(point => {
    // A hidden star has no links.
    if (point.hidden) return
    const gx = Math.floor(point.x / CONNECTION_CELL_SIZE)
    const gy = Math.floor(point.y / CONNECTION_CELL_SIZE)
    const key = `${gx},${gy}`
    const cell = connectionGrid.get(key)
    if (cell) {
      cell.push(point)
    } else {
      connectionGrid.set(key, [point])
    }
  })

  // Links between nearby stars. Each star is compared only with the stars in
  // its own and the eight surrounding grid cells.
  starPoints.forEach(point => {
    if (point.hidden) return
    const gx = Math.floor(point.x / CONNECTION_CELL_SIZE)
    const gy = Math.floor(point.y / CONNECTION_CELL_SIZE)

    for (let oy = -1; oy <= 1; oy++) {
      for (let ox = -1; ox <= 1; ox++) {
        const cell = connectionGrid.get(`${gx + ox},${gy + oy}`)
        if (!cell) continue

        cell.forEach(otherPoint => {
          if (otherPoint.index <= point.index) return

          const d = Math.hypot(point.x - otherPoint.x, point.y - otherPoint.y)
          const maxDist = point.star.isMega || otherPoint.star.isMega ? 180 : 80
          if (d < maxDist) {
            ctx.beginPath(); ctx.moveTo(point.x, point.y); ctx.lineTo(otherPoint.x, otherPoint.y)
            const alpha = (point.star.isMega || otherPoint.star.isMega) ? 0.12 : 0.08
            ctx.strokeStyle = `rgba(255,255,255,${alpha * (1 - d / maxDist)})`
            ctx.lineWidth = point.star.isMega || otherPoint.star.isMega ? 1 : 0.5
            ctx.stroke()
          }
        })
      }
    }
  })

  // Trails, drawn beneath the stars: a fading streak in the star's colour
  // behind each moving star. A trail is deleted once its points have expired.
  if (scene.trails.size > 0) {
    const trails = scene.trails
    ctx.lineCap = 'round'
    starPoints.forEach(point => {
      if (point.hidden || !point.motionKey) return
      const history = trails.get(point.motionKey)
      if (!history) return
      while (history.length > 0 && now - history[0].time > TRAIL_LIFETIME_MS) {
        history.shift()
      }
      if (history.length === 0) {
        trails.delete(point.motionKey)
        return
      }
      hasActiveMotion = true
      let previous: { x: number; y: number } = point
      for (let i = history.length - 1; i >= 0; i--) {
        const crumb = history[i]
        const fade = 1 - (now - crumb.time) / TRAIL_LIFETIME_MS
        ctx.globalAlpha = 0.3 * fade
        ctx.strokeStyle = point.star.color
        ctx.lineWidth = 3.4 * fade + 0.3
        ctx.beginPath()
        ctx.moveTo(previous.x, previous.y)
        ctx.lineTo(crumb.x, crumb.y)
        ctx.stroke()
        previous = crumb
      }
    })
    ctx.globalAlpha = 1
    // Expire trails that no drawn star owns any more, such as the optimistic
    // star's trail after the star takes its database key.
    for (const [key, history] of trails) {
      while (history.length > 0 && now - history[0].time > TRAIL_LIFETIME_MS) {
        history.shift()
      }
      if (history.length === 0) trails.delete(key)
      else hasActiveMotion = true
    }
  }

  // Stars: one drawImage per star from the sprite cache, with a slow twinkle
  // on alpha and scale. The twinkle is small enough to look smooth at the idle
  // repaint rate of about 11 fps.
  const twinkleEnabled = !scene.reducedMotion
  starPoints.forEach(({ star, x, y, hidden }) => {
    if (hidden) return
    const isHovered = scene.hovered === star
    const isCurrentVisitStar = isVisitStar(star, visitStar)
    const isMega = star.isMega
    const isOwnDragging = isCurrentVisitStar && scene.dragging

    const look = getStarLook(star)
    const sprite = getStarSprite(star.color, look.archetype, Boolean(isMega))
    if (!sprite) return

    const twinkle = twinkleEnabled
      ? Math.sin(now * look.twinkleSpeed + look.twinklePhase)
      : 0
    const emphasis = isHovered || isOwnDragging ? 1.3 : 1
    const dest = (isMega ? 64 : 30) * look.scale * emphasis * (1 + twinkle * 0.05)

    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(look.rotation)
    ctx.globalAlpha = Math.min(1, (isHovered || isOwnDragging ? 1 : 0.82) + twinkle * 0.14)
    ctx.drawImage(sprite, -dest / 2, -dest / 2, dest, dest)
    ctx.restore()

    if (isHovered) {
      ctx.strokeStyle = star.color + '80'
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(x - 10, y); ctx.lineTo(x + 10, y)
      ctx.moveTo(x, y - 10); ctx.lineTo(x, y + 10)
      ctx.stroke()
    }

    if (isCurrentVisitStar && !isMega) {
      const ringRadius = isOwnDragging ? 14 : 12
      ctx.strokeStyle = star.color + '38'
      ctx.lineWidth = 4
      ctx.beginPath()
      ctx.arc(x, y, ringRadius, 0, Math.PI * 2)
      ctx.stroke()

      ctx.strokeStyle = star.color + 'd0'
      ctx.lineWidth = 1.8
      ctx.beginPath()
      ctx.arc(x, y, ringRadius - 2, 0, Math.PI * 2)
      ctx.stroke()
    }
  })

  // Impacts: a flash at the centre of each effect, and sparks for a landing.
  // The wave itself is visible only as the displacement applied above.
  for (const wave of activeWaves) {
    const { effect, t, cx, cy } = wave

    // Flash: white at the centre fading into the star's colour, over the first
    // 30% of the effect.
    if (t < 0.3) {
      const flashFade = 1 - t / 0.3
      const isImpact = effect.kind === 'shockwave'
      const flashRadius = (isImpact ? 26 : 14) + (isImpact ? 44 : 18) * (t / 0.3)
      const flash = ctx.createRadialGradient(cx, cy, 0, cx, cy, flashRadius)
      flash.addColorStop(0, '#ffffff')
      flash.addColorStop(0.3, effect.color)
      flash.addColorStop(1, 'transparent')
      ctx.globalAlpha = flashFade * flashFade * (isImpact ? 0.85 : 0.5)
      ctx.fillStyle = flash
      ctx.beginPath()
      ctx.arc(cx, cy, flashRadius, 0, Math.PI * 2)
      ctx.fill()
    }

    // Sparks: streaks that decelerate outward over the first 65%.
    if (effect.sparks && t < 0.65) {
      const sparkT = t / 0.65
      const travel = 1 - Math.pow(1 - sparkT, 3)
      const trail = 1 - Math.pow(1 - Math.max(0, sparkT - 0.07), 3)
      const sparkFade = Math.pow(1 - sparkT, 1.4)
      ctx.lineCap = 'round'
      for (const spark of effect.sparks) {
        const cos = Math.cos(spark.angle)
        const sin = Math.sin(spark.angle)
        ctx.globalAlpha = sparkFade * 0.9
        ctx.strokeStyle = effect.color
        ctx.lineWidth = spark.size * sparkFade + 0.3
        ctx.beginPath()
        ctx.moveTo(cx + cos * spark.speed * trail, cy + sin * spark.speed * trail)
        ctx.lineTo(cx + cos * spark.speed * travel, cy + sin * spark.speed * travel)
        ctx.stroke()
      }
    }
  }
  ctx.globalAlpha = 1
  // Check the scene and not activeWaves: a glide that landed during this frame
  // queued its pulse after activeWaves was built.
  if (scene.effects.length > 0) hasActiveMotion = true

  // Keep the tooltip on its star while the star moves or a wave displaces it.
  const hoveredPoint = starPoints.find(point => point.star === scene.hovered)
  if (hoveredPoint && tooltip?.classList.contains('is-visible')) {
    tooltip.style.left = `${hoveredPoint.x}px`
    tooltip.style.top = `${hoveredPoint.y - TOOLTIP_LIFT_PX}px`
  }

  return hasActiveMotion
}

/**
 * Paint the entrance flight at progress `t` on the overlay canvas: the star as
 * a comet heading for (toX, toY), in viewport pixels.
 */
export function drawEntranceComet(
  ctx: CanvasRenderingContext2D,
  flight: EntranceFlight,
  color: string,
  toX: number,
  toY: number,
  t: number,
): void {
  const control = flightControlPoint(flight.fromX, flight.fromY, toX, toY)
  const head = flightPoint(flight, control, toX, toY, t)

  // Tapered tail, sampled at earlier points of the flight.
  const ghostCount = 8
  let previous = head
  ctx.lineCap = 'round'
  for (let ghost = 1; ghost <= ghostCount; ghost++) {
    const ghostT = t - (ghost * 30) / flight.duration
    if (ghostT <= 0) break
    const ghostPoint = flightPoint(flight, control, toX, toY, ghostT)
    const fade = 1 - ghost / (ghostCount + 1)
    ctx.globalAlpha = 0.32 * fade
    ctx.strokeStyle = color
    ctx.lineWidth = 5.5 * fade + 0.5
    ctx.beginPath()
    ctx.moveTo(previous.x, previous.y)
    ctx.lineTo(ghostPoint.x, ghostPoint.y)
    ctx.stroke()
    previous = ghostPoint
  }

  // Head: glow, body in the star's colour, white core.
  const glow = ctx.createRadialGradient(head.x, head.y, 0, head.x, head.y, 34)
  glow.addColorStop(0, color)
  glow.addColorStop(0.35, color + '50')
  glow.addColorStop(1, 'transparent')
  ctx.globalAlpha = 1
  ctx.fillStyle = glow
  ctx.beginPath()
  ctx.arc(head.x, head.y, 34, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.arc(head.x, head.y, 5, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#ffffff'
  ctx.beginPath()
  ctx.arc(head.x, head.y, 2, 0, Math.PI * 2)
  ctx.fill()
}
