/**
 * Renderer for the page background: a drifting grid with a node graph on top.
 *
 * It draws with the Canvas 2D API only and receives sizes, input, and the
 * device profile as plain values (see protocol.ts), so the same code runs on
 * the main thread or in a worker on an OffscreenCanvas.
 */
import { buildGraph, type Graph, type GraphNode } from './graph.ts'
import { sameProfile, type PerformanceProfile } from './profile.ts'
import type { BackgroundMessage } from './protocol.ts'

export type Canvas2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

/** The part of a canvas the renderer uses: an HTMLCanvasElement or an OffscreenCanvas. */
export interface RendererCanvas {
  width: number
  height: number
  getContext(contextId: '2d', options?: CanvasRenderingContext2DSettings): Canvas2D | null
}

/** Frame scheduling and time source, injectable so tests can step frames by hand. */
export interface FrameClock {
  now(): number
  request(callback: (time: number) => void): number
  cancel(id: number): void
}

export interface RendererOptions {
  reducedMotion: boolean
  clock?: FrameClock
}

export interface BackgroundRenderer {
  /** Sizes are CSS pixels. The first call builds the graph and starts the frame loop. */
  resize(width: number, height: number, profile: PerformanceProfile): void
  setPointer(x: number, y: number): void
  pointerLeave(): void
  /** A click or tap: starts a ripple and pushes nearby nodes away. */
  interact(x: number, y: number): void
  endInteraction(): void
  setGyro(x: number, y: number): void
  setScrollProgress(progress: number): void
  /** While true the simulation keeps running but nothing is painted. */
  setCovered(covered: boolean): void
  /** While true the frame loop is stopped. */
  setHidden(hidden: boolean): void
  /** Test hook: the live graph. */
  inspect(): { nodes: readonly GraphNode[]; edges: readonly [number, number][] }
  dispose(): void
}

const TAU = Math.PI * 2
/**
 * A halo fades by a constant factor each frame and would never reach zero on
 * its own. Below this it is invisible (under 1/255 of any colour or 0.01px of
 * any radius), so it snaps to exactly zero and the node joins the idle batch.
 */
const HALO_FLOOR = 0.001

const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), max)

const defaultClock: FrameClock = {
  now: () => performance.now(),
  request: (callback) => requestAnimationFrame(callback),
  cancel: (id) => cancelAnimationFrame(id),
}

export function createBackgroundRenderer(canvas: RendererCanvas, options: RendererOptions): BackgroundRenderer | null {
  // Every frame paints the full viewport with an opaque gradient, so an
  // alpha channel only adds compositing work without affecting the result.
  const ctx = canvas.getContext('2d', { alpha: false })
  if (!ctx) return null
  const clock = options.clock ?? defaultClock

  let w = 0
  let h = 0
  let profile: PerformanceProfile | null = null
  let dpr = 1
  let backdrop: CanvasGradient | string = '#000000'
  let graph: Graph = { nodes: [], edges: [] }

  const resizeCanvas = () => {
    canvas.width = w * dpr
    canvas.height = h * dpr
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.scale(dpr, dpr)
    const gradient = ctx.createLinearGradient(0, 0, w, h)
    gradient.addColorStop(0, '#000000')
    gradient.addColorStop(0.4, '#000508')
    gradient.addColorStop(0.75, '#000204')
    gradient.addColorStop(1, '#000000')
    backdrop = gradient
  }

  const inspect = () => graph

  if (options.reducedMotion) {
    // Reduced motion gets a plain black canvas and no frame loop.
    const noop = () => {}
    return {
      resize(width, height, next) {
        w = width
        h = height
        dpr = next.dpr
        resizeCanvas()
        ctx.fillStyle = '#000000'
        ctx.fillRect(0, 0, w, h)
      },
      setPointer: noop,
      pointerLeave: noop,
      interact: noop,
      endInteraction: noop,
      setGyro: noop,
      setScrollProgress: noop,
      setCovered: noop,
      setHidden: noop,
      inspect,
      dispose: noop,
    }
  }

  let frameId = 0
  let covered = false
  let hidden = false
  let disposed = false
  let scrollProgress = 0
  const gyro = { x: 0, y: 0 }
  // Position in CSS px and smoothed speed in px per frame. stepPointer derives
  // `engaged`, `intensity`, and `reach` once per frame.
  const pointer = { x: 0, y: 0, inViewport: false, velocity: 0, boostUntil: 0, engaged: false, intensity: 0, reach: 0 }
  const lastPointer = { x: 0, y: 0 }
  // The click ripple. `strength` decays every frame. paintGrid derives `radius`
  // (0 once the ripple has faded) and `gridPush` for the frame being painted.
  const ripple = { x: 0, y: 0, strength: 0, radius: 0, gridPush: 0 }
  const lastInteraction = { x: 0, y: 0, time: 0 }
  let interactionBurstEnd = 0
  let lastFrameTime = 0
  let lastDecayTime = 0
  let frameInterval = 0
  // Per-frame scratch, reused so the frame loop does not grow the heap.
  let expRows = new Float64Array(0)
  let expCols = new Float64Array(0)
  const farLines: number[] = []
  const idleNodes: GraphNode[] = []
  const litNodes: GraphNode[] = []
  const pt = { x: 0, y: 0 }

  const isTilted = () => Math.abs(gyro.x) > 0.001 || Math.abs(gyro.y) > 0.001

  /** Starts the grid ripple at a click and pushes the nodes around it outward. */
  const startRipple = (profile: PerformanceProfile, cx: number, cy: number) => {
    const { nodes } = graph
    const compact = profile.isCompact
    ripple.x = cx
    ripple.y = cy
    ripple.strength = compact ? 1.04 : 0.8
    const clickRadius = compact ? 176 : 200
    const clickForce = compact ? 5.8 : 3
    const pushedIds = new Set<number>()

    const push = (node: GraphNode, strength: number, ddx: number, ddy: number, dist: number) => {
      let unitX = ddx / dist
      let unitY = ddy / dist

      // A click on top of a node has no direction to push in, so pick one.
      if (Math.abs(ddx) + Math.abs(ddy) < 0.5) {
        const angle = Math.random() * Math.PI * 2
        unitX = Math.cos(angle)
        unitY = Math.sin(angle)
      }

      node.vx += unitX * strength * (compact ? 1.7 : 1)
      node.vy += unitY * strength * (compact ? 1.7 : 1)
      if (compact) {
        node.x = clamp(node.x + unitX * strength * 2.15, 24, w - 24)
        node.y = clamp(node.y + unitY * strength * 2.15, 24, h - 24)
      }
      node.halo = Math.min(1, node.halo + strength * (compact ? 0.44 : 0.2))
      pushedIds.add(node.id)
    }

    for (const node of nodes) {
      const ddx = node.x - cx
      const ddy = node.y - cy
      const dist = Math.hypot(ddx, ddy) || 1
      if (dist < clickRadius) push(node, (1 - dist / clickRadius) * clickForce, ddx, ddy, dist)
    }

    // A phone's graph is sparse, so a tap can land where few nodes are in
    // range. It then also pushes the nearest nodes within a wider radius.
    if (profile.isPhone && pushedIds.size < 7) {
      const widerRadius = clickRadius * 1.9
      const nearest = nodes
        .map(node => {
          const ddx = node.x - cx
          const ddy = node.y - cy
          return { node, ddx, ddy, dist: Math.hypot(ddx, ddy) || 1 }
        })
        .sort((a, b) => a.dist - b.dist)
        .slice(0, 8)

      for (const { node, ddx, ddy, dist } of nearest) {
        if (pushedIds.has(node.id) || dist > widerRadius) continue
        push(node, Math.max(0.55, (1 - dist / widerRadius) * clickForce * 0.88), ddx, ddy, dist)
      }
    }
  }

  /** Updates the pointer's smoothed speed and the values the stages derive from it. */
  const stepPointer = (profile: PerformanceProfile, now: number) => {
    const compact = profile.isCompact
    // Touch has no hover, so a tap on a phone keeps the pointer engaged for
    // 220ms through boostUntil.
    const boostRemaining = Math.max(0, pointer.boostUntil - now)
    const boost = clamp(boostRemaining / 220, 0, 1)
    pointer.engaged = pointer.inViewport || boostRemaining > 0
    pointer.velocity = 0.18 * Math.hypot(pointer.x - lastPointer.x, pointer.y - lastPointer.y) + 0.82 * pointer.velocity
    lastPointer.x = pointer.x
    lastPointer.y = pointer.y

    // A fast pointer acts on the graph and the grid more strongly and from
    // further away. `reach` is only read while the pointer is engaged.
    pointer.intensity = pointer.engaged
      ? clamp(
          pointer.velocity / (compact ? 260 : 180) + boost * (profile.isPhone ? 0.38 : 0),
          compact ? 0.03 : 0.08,
          compact ? 0.44 : 0.92
        )
      : compact ? 0.03 : 0.06
    pointer.reach = (compact ? 180 : 280) + pointer.velocity * (compact ? 0.22 : 0.8) + boost * (profile.isPhone ? 28 : 0)
  }

  /**
   * Advances every node by one frame. A node drifts around its anchor, a
   * spring pulls it toward the drifting point, the pointer pushes it away and
   * lights its halo, and the device tilt nudges it.
   */
  const simulate = (profile: PerformanceProfile, time: number, decayDt: number) => {
    const { nodes } = graph
    const compact = profile.isCompact
    const { intensity, reach } = pointer
    const pointerPushes = pointer.engaged && !profile.isLowPower
    const tilted = isTilted()
    const haloDecay = Math.pow(0.92, decayDt)
    const springX = compact ? 0.019 : 0.016
    const springY = compact ? 0.016 : 0.014
    const sway = profile.isPhone ? 0.22 : compact ? 0.018 : 0.45
    const pushGain = compact ? 0.19 + intensity * 0.34 : 0.7 + intensity * 1.2
    const haloPerForce = compact ? 0.22 : 0.45
    const haloFromSpeed = intensity * (compact ? 0.1 : 0.32)
    const damping = compact ? 0.89 : 0.9

    for (let nodeIndex = 0; nodeIndex < nodes.length; nodeIndex += 1) {
      const node = nodes[nodeIndex]
      node.halo *= haloDecay
      if (node.halo < HALO_FLOOR) node.halo = 0
      const driftX = Math.sin(time * node.driftSpeed + node.phase) * node.driftRadius
      const driftY = Math.cos(time * node.swirlSpeed + node.phase * 1.2) * node.driftRadius * 0.6
      const jX = Math.sin(time * 0.6 + node.phase * 1.7) * node.jitter
      const jY = Math.cos(time * 0.5 + node.phase * 1.3) * node.jitter
      node.baseX = clamp(node.anchorX + driftX + jX, 36, w - 36)
      node.baseY = clamp(node.anchorY + driftY + jY, 36, h - 36)

      node.vx += (node.baseX - node.x) * springX + Math.sin(time * 1.2 + node.phase) * sway
      node.vy += (node.baseY - node.y) * springY + Math.cos(time + node.phase) * sway

      if (pointerPushes) {
        const ddx = pointer.x - node.x
        const ddy = pointer.y - node.y
        const dist = Math.sqrt(ddx * ddx + ddy * ddy) || 0.001
        if (dist < reach) {
          const force = (1 - dist / reach) * pushGain
          node.vx -= (ddx / dist) * force
          node.vy -= (ddy / dist) * force
          node.halo = Math.min(1, node.halo + force * haloPerForce + haloFromSpeed)
        }
      }

      if (tilted) {
        node.vx += gyro.x * (compact ? 0.09 : 0.25)
        node.vy += gyro.y * (compact ? 0.07 : 0.18)
      }

      node.vx *= damping
      node.vy *= damping
      node.x = clamp(node.x + node.vx, 24, w - 24)
      node.y = clamp(node.y + node.vy, 24, h - 24)
    }
  }

  // Moves a grid vertex away from the ripple's centre and leaves the result
  // in `pt`. Anything outside the ripple's bounding square is outside the
  // ripple, so most vertices skip the square root.
  const pushFromRipple = (x: number, y: number) => {
    pt.x = x
    pt.y = y
    const dx = x - ripple.x
    const dy = y - ripple.y
    const radius = ripple.radius
    if (dx >= radius || dx <= -radius || dy >= radius || dy <= -radius) return
    const dist = Math.sqrt(dx * dx + dy * dy) || 1
    if (dist < radius) {
      const push = (1 - dist / radius) * ripple.strength * ripple.gridPush
      pt.x += (dx / dist) * push
      pt.y += (dy / dist) * push
    }
  }

  /**
   * The grid for low-power devices and phones: one vertex per cell, one
   * colour, and no pointer pull. Only the ripple bends the lines.
   */
  const paintSimpleGrid = (compact: boolean, hueShift: number, spacing: number, offX: number, offY: number) => {
    const rippling = ripple.radius > 0

    const traceLine = (isVertical: boolean, base: number) => {
      const steps = Math.ceil(((isVertical ? h : w) + spacing * 2) / spacing)
      for (let s = 0; s <= steps; s++) {
        let drawX = isVertical ? base : -spacing + s * spacing + offX
        let drawY = isVertical ? -spacing + s * spacing + offY : base

        if (rippling) {
          pushFromRipple(drawX, drawY)
          drawX = pt.x
          drawY = pt.y
        }

        if (s === 0) ctx.moveTo(drawX, drawY)
        else ctx.lineTo(drawX, drawY)
      }
    }

    if (rippling && compact) {
      // On compact layouts the ripple also brightens and thickens the lines
      // that cross it, so each line takes its own stroke while it lasts.
      const strokeTinted = (isVertical: boolean, base: number, rippleCentre: number) => {
        let alpha = 0.12
        let hue = 186 + hueShift
        let lineWidth = 0.82
        const distToRipple = Math.abs(rippleCentre - base)
        if (distToRipple < ripple.radius) {
          const tint = (1 - distToRipple / ripple.radius) * ripple.strength
          alpha += tint * 0.5
          hue = 186 + tint * 50
          lineWidth += tint * 0.4
        }
        ctx.beginPath()
        traceLine(isVertical, base)
        ctx.strokeStyle = `hsla(${hue}, 100%, 56%, ${alpha})`
        ctx.lineWidth = lineWidth
        ctx.stroke()
      }
      for (let x = -spacing; x < w + spacing; x += spacing) strokeTinted(true, x + offX, ripple.x)
      for (let y = -spacing; y < h + spacing; y += spacing) strokeTinted(false, y + offY, ripple.y)
    } else {
      ctx.beginPath()
      for (let x = -spacing; x < w + spacing; x += spacing) {
        traceLine(true, x + offX)
      }
      for (let y = -spacing; y < h + spacing; y += spacing) {
        traceLine(false, y + offY)
      }
      ctx.strokeStyle = `hsla(${186 + hueShift}, 100%, 56%, ${compact ? 0.12 : 0.09})`
      ctx.lineWidth = 0.82
      ctx.stroke()
    }

    if (compact) return

    // Wide layouts add a brighter line every fifth cell.
    const majorSpacing = spacing * 5
    ctx.beginPath()
    for (let x = -majorSpacing; x < w + majorSpacing; x += majorSpacing) {
      const bx = x + offX
      ctx.moveTo(bx, -majorSpacing + offY)
      ctx.lineTo(bx, h + majorSpacing + offY)
    }
    for (let y = -majorSpacing; y < h + majorSpacing; y += majorSpacing) {
      const by = y + offY
      ctx.moveTo(-majorSpacing + offX, by)
      ctx.lineTo(w + majorSpacing + offX, by)
    }

    ctx.strokeStyle = 'hsla(191, 100%, 72%, 0.12)'
    ctx.lineWidth = 1
    ctx.stroke()

    if (!rippling) return

    // The ripple shows as a glow and a ring that grow as it fades. 0.8 is the
    // strength a wide-layout ripple starts at.
    const pulseProgress = 1 - clamp(ripple.strength / 0.8, 0, 1)
    const pulseRadius = 44 + pulseProgress * 188
    const pulse = ctx.createRadialGradient(
      ripple.x,
      ripple.y,
      0,
      ripple.x,
      ripple.y,
      pulseRadius
    )
    pulse.addColorStop(0, `hsla(184, 100%, 68%, ${ripple.strength * 0.24})`)
    pulse.addColorStop(0.58, `hsla(212, 100%, 62%, ${ripple.strength * 0.12})`)
    pulse.addColorStop(1, 'rgba(0, 0, 0, 0)')
    ctx.fillStyle = pulse
    ctx.beginPath()
    ctx.arc(ripple.x, ripple.y, pulseRadius, 0, Math.PI * 2)
    ctx.fill()

    ctx.strokeStyle = `hsla(188, 100%, 74%, ${ripple.strength * 0.42})`
    ctx.lineWidth = 1.2
    ctx.beginPath()
    ctx.arc(ripple.x, ripple.y, pulseRadius * 0.82, 0, Math.PI * 2)
    ctx.stroke()
  }

  /**
   * The full grid: two vertices per cell, so the pointer can pull the lines
   * toward itself and the ripple can bend them. Lines near the pointer or the
   * ripple are tinted.
   */
  const paintDetailedGrid = (compact: boolean, hueShift: number, spacing: number, offX: number, offY: number) => {
    const p = pointer
    const engaged = p.engaged
    const rippling = ripple.radius > 0
    const rippleTint = compact ? 0.43 : 0.3
    const step = spacing / 2
    const pullRadius = engaged ? (compact ? 150 : 320) + p.velocity * (compact ? 0.1 : 0.6) : 0
    const pullRadiusSq = pullRadius * pullRadius || 1

    // Lines the pointer does not tint share one colour, and while nothing
    // bends them they are straight, so they are traced into a single path
    // and stroked once. Parallel lines never cross, so one stroke composites
    // exactly like one stroke per line. Lines near the pointer or a click
    // keep their own colour and their own stroke.
    const baseHue = 180 + hueShift
    const baseAlphaV = 0.1 + p.intensity * 0.2
    const baseAlphaH = 0.08 + p.intensity * 0.18
    const straight = !engaged && !rippling
    const vSteps = Math.ceil((h + spacing * 2) / step)
    const hSteps = Math.ceil((w + spacing * 2) / step)

    if (engaged) {
      // The pull is a Gaussian of the distance to the pointer, and
      // exp(-(dx² + dy²) / r²) = exp(-dx² / r²) · exp(-dy² / r²). Every
      // vertical line shares the same rows and every horizontal line the
      // same columns, so each factor is evaluated once per row or column
      // instead of once per vertex.
      if (expRows.length < vSteps + 1) expRows = new Float64Array(vSteps + 1)
      if (expCols.length < hSteps + 1) expCols = new Float64Array(hSteps + 1)
      for (let s = 0; s <= vSteps; s++) {
        const ddy = p.y - (-spacing + s * step + offY)
        expRows[s] = Math.exp(-(ddy * ddy) / pullRadiusSq)
      }
      for (let s = 0; s <= hSteps; s++) {
        const ddx = p.x - (-spacing + s * step + offX)
        expCols[s] = Math.exp(-(ddx * ddx) / pullRadiusSq)
      }
    }

    const traceVertical = (bx: number) => {
      if (straight) {
        ctx.moveTo(bx, -spacing + offY)
        ctx.lineTo(bx, -spacing + vSteps * step + offY)
        return
      }
      const ddx = p.x - bx
      const expX = engaged ? Math.exp(-(ddx * ddx) / pullRadiusSq) : 0
      for (let s = 0; s <= vSteps; s++) {
        let drawX = bx
        let drawY = -spacing + s * step + offY

        if (engaged) {
          const ddy = p.y - drawY
          const inf = expX * expRows[s]
          drawX += ddx * inf * 0.22
          drawY += ddy * inf * 0.04
        }

        if (rippling) {
          pushFromRipple(drawX, drawY)
          drawX = pt.x
          drawY = pt.y
        }

        if (s === 0) ctx.moveTo(drawX, drawY)
        else ctx.lineTo(drawX, drawY)
      }
    }

    const traceHorizontal = (by: number) => {
      if (straight) {
        ctx.moveTo(-spacing + offX, by)
        ctx.lineTo(-spacing + hSteps * step + offX, by)
        return
      }
      const ddy = p.y - by
      const expY = engaged ? Math.exp(-(ddy * ddy) / pullRadiusSq) : 0
      for (let s = 0; s <= hSteps; s++) {
        let drawX = -spacing + s * step + offX
        let drawY = by

        if (engaged) {
          const ddx = p.x - drawX
          const inf = expCols[s] * expY
          drawY += ddy * inf * 0.22
          drawX += ddx * inf * 0.04
        }

        if (rippling) {
          pushFromRipple(drawX, drawY)
          drawX = pt.x
          drawY = pt.y
        }

        if (s === 0) ctx.moveTo(drawX, drawY)
        else ctx.lineTo(drawX, drawY)
      }
    }

    farLines.length = 0
    for (let x = -spacing; x < w + spacing; x += spacing) {
      const bx = x + offX
      const hue = baseHue + (p.inViewport ? clamp(1 - Math.abs(p.x - bx) / 420, 0, 1) * 30 : 0)
      let alpha = baseAlphaV + (p.inViewport ? clamp(1 - Math.abs(p.x - bx) / 360, 0, 1) * 0.2 : 0)

      if (rippling) {
        const distToRipple = Math.abs(ripple.x - bx)
        if (distToRipple < ripple.radius) {
          alpha += (1 - distToRipple / ripple.radius) * ripple.strength * rippleTint
        }
      }

      if (hue === baseHue && alpha === baseAlphaV) {
        farLines.push(bx)
        continue
      }

      ctx.strokeStyle = `hsla(${hue}, 100%, 50%, ${alpha})`
      ctx.lineWidth = 0.8
      ctx.beginPath()
      traceVertical(bx)
      ctx.stroke()
    }
    if (farLines.length > 0) {
      ctx.strokeStyle = `hsla(${baseHue}, 100%, 50%, ${baseAlphaV})`
      ctx.lineWidth = 0.8
      ctx.beginPath()
      for (let i = 0; i < farLines.length; i++) traceVertical(farLines[i])
      ctx.stroke()
    }

    farLines.length = 0
    for (let y = -spacing; y < h + spacing; y += spacing) {
      const by = y + offY
      const hue = baseHue + (p.inViewport ? clamp(1 - Math.abs(p.y - by) / 360, 0, 1) * 30 : 0)
      let alpha = baseAlphaH + (p.inViewport ? clamp(1 - Math.abs(p.y - by) / 320, 0, 1) * 0.18 : 0)

      if (rippling) {
        const distToRipple = Math.abs(ripple.y - by)
        if (distToRipple < ripple.radius) {
          alpha += (1 - distToRipple / ripple.radius) * ripple.strength * rippleTint
        }
      }

      if (hue === baseHue && alpha === baseAlphaH) {
        farLines.push(by)
        continue
      }

      ctx.strokeStyle = `hsla(${hue}, 100%, 50%, ${alpha})`
      ctx.lineWidth = 0.78
      ctx.beginPath()
      traceHorizontal(by)
      ctx.stroke()
    }
    if (farLines.length > 0) {
      ctx.strokeStyle = `hsla(${baseHue}, 100%, 50%, ${baseAlphaH})`
      ctx.lineWidth = 0.78
      ctx.beginPath()
      for (let i = 0; i < farLines.length; i++) traceHorizontal(farLines[i])
      ctx.stroke()
    }
  }

  const paintGrid = (profile: PerformanceProfile, time: number, hueShift: number) => {
    const compact = profile.isCompact
    const simple = profile.isLowPower || profile.isPhone
    const spacing = compact
      ? clamp(w / 22, 18, 22)
      : simple
        ? clamp(w / 34, 22, 30)
        : clamp(w / 44, 26, 34)

    // The grid drifts diagonally and shifts with the device tilt, or with the
    // pointer when there is no tilt.
    const tilted = isTilted()
    const followsPointer = pointer.engaged && !profile.isLowPower
    const gridDriftX = (time * (compact ? 0.72 : 1.5)) % spacing
    const gridDriftY = (time * (compact ? 0.62 : 1.3)) % spacing
    const parallaxX = tilted ? gyro.x * w * (compact ? 0.04 : 0.08) : (followsPointer ? (pointer.x - w / 2) * (compact ? 0.05 : 0.1) : 0)
    const parallaxY = tilted ? gyro.y * h * (compact ? 0.03 : 0.06) : (followsPointer ? (pointer.y - h / 2) * (compact ? 0.05 : 0.1) : 0)
    const offX = (gridDriftX + parallaxX) % spacing
    const offY = (gridDriftY + parallaxY) % spacing

    ripple.radius = ripple.strength > 0.01 ? (compact ? 210 : 300) * ripple.strength : 0
    ripple.gridPush = compact ? 34 : 30

    ctx.save()
    ctx.globalAlpha = simple ? (compact ? 0.74 : 0.72) : 0.9
    if (simple) paintSimpleGrid(compact, hueShift, spacing, offX, offY)
    else paintDetailedGrid(compact, hueShift, spacing, offX, offY)
    ctx.restore()
  }

  const paintEdges = (profile: PerformanceProfile, hueShift: number) => {
    const { nodes, edges } = graph
    ctx.lineCap = 'round'

    // Edges stay one stroke each (their round caps overlap at shared nodes,
    // and stacking those is part of the look), but the colour is only
    // re-parsed when it actually changes. An edge between two unlit nodes has
    // highlight 0, where the per-edge formula below gives exactly this string,
    // so it is built once per frame. The two must stay the same formula.
    const idleEdgeStyle = `hsla(${180 + hueShift}, 100%, ${profile.isCompact ? 62 : 50}%, ${profile.isLowPower ? 0.18 : profile.isCompact ? 0.1 : 0.14})`
    let lastStroke = ''
    let lastWidth = -1
    for (let edgeIndex = 0; edgeIndex < edges.length; edgeIndex += 1) {
      const [a, b] = edges[edgeIndex]
      const from = nodes[a]
      const to = nodes[b]
      const highlight = Math.max(from.halo, to.halo) * (profile.isLowPower ? 0.6 : profile.isCompact ? 0.56 : 0.82)
      const hue = 180 + hueShift + highlight * 60
      const alpha = profile.isLowPower ? 0.18 : profile.isCompact ? 0.1 + highlight * 0.22 : 0.14 + highlight * 0.35
      const style = highlight === 0
        ? idleEdgeStyle
        : `hsla(${hue}, 100%, ${profile.isCompact ? 62 + highlight * 8 : 50 + highlight * 15}%, ${alpha})`
      const width = profile.isLowPower ? 0.7 : profile.isCompact ? 0.46 + highlight * 0.58 : 0.5 + highlight * 1.2
      if (style !== lastStroke) {
        ctx.strokeStyle = style
        lastStroke = style
      }
      if (width !== lastWidth) {
        ctx.lineWidth = width
        lastWidth = width
      }
      ctx.beginPath()
      ctx.moveTo(from.x, from.y)
      ctx.lineTo(to.x, to.y)
      ctx.stroke()
    }
  }

  const nodeRadius = (node: GraphNode) => node.radius * (0.78 + node.depth * 0.26)

  /** Traces one circle per node into a single path, each `scale` times the node's radius plus `grow`. */
  const traceCircles = (list: GraphNode[], scale: number, grow = 0) => {
    ctx.beginPath()
    for (let i = 0; i < list.length; i++) {
      const node = list[i]
      const radius = nodeRadius(node) * scale + grow
      ctx.moveTo(node.x + radius, node.y)
      ctx.arc(node.x, node.y, radius, 0, TAU)
    }
  }

  const traceCircle = (node: GraphNode, radius: number) => {
    ctx.beginPath()
    ctx.arc(node.x, node.y, radius, 0, TAU)
  }

  /**
   * Each node is a glow, a core, and a ring. Nodes whose halo has fully faded
   * all share one colour, so each of those layers is one batched pass. Lit
   * nodes follow one by one with their own colours and sizes.
   */
  const paintNodes = (profile: PerformanceProfile, hueShift: number) => {
    const { nodes } = graph
    idleNodes.length = 0
    litNodes.length = 0
    for (let nodeIndex = 0; nodeIndex < nodes.length; nodeIndex += 1) {
      const node = nodes[nodeIndex]
      if (node.halo === 0) idleNodes.push(node)
      else litNodes.push(node)
    }
    const idleHue = 180 + hueShift

    if (profile.isLowPower) {
      // Flat fills and no ring.
      if (idleNodes.length > 0) {
        ctx.fillStyle = `hsla(${idleHue}, 100%, 58%, 0.16)`
        traceCircles(idleNodes, 2.1)
        ctx.fill()

        ctx.fillStyle = `hsla(${idleHue}, 100%, 64%, 0.72)`
        traceCircles(idleNodes, 1.35)
        ctx.fill()
      }
      for (let i = 0; i < litNodes.length; i++) {
        const node = litNodes[i]
        const r = nodeRadius(node)
        const nodeHue = 180 + hueShift + node.halo * 60
        ctx.fillStyle = `hsla(${nodeHue}, 100%, 58%, ${0.16 + node.halo * 0.14})`
        traceCircle(node, r * 2.1)
        ctx.fill()

        ctx.fillStyle = `hsla(${nodeHue}, 100%, 64%, ${0.72 + node.halo * 0.14})`
        traceCircle(node, r * 1.35)
        ctx.fill()
      }
    } else if (profile.isPhone) {
      // Flat fills with a ring.
      if (idleNodes.length > 0) {
        ctx.fillStyle = `hsla(${idleHue}, 100%, 58%, 0.18)`
        traceCircles(idleNodes, 2)
        ctx.fill()

        ctx.fillStyle = `hsla(${idleHue}, 100%, 68%, 0.68)`
        traceCircles(idleNodes, 1.05)
        ctx.fill()

        ctx.strokeStyle = `hsla(${idleHue}, 100%, 78%, 0.09)`
        ctx.lineWidth = 0.34
        traceCircles(idleNodes, 1, 1)
        ctx.stroke()
      }
      for (let i = 0; i < litNodes.length; i++) {
        const node = litNodes[i]
        const r = nodeRadius(node)
        const nodeHue = 180 + hueShift + node.halo * 60
        ctx.fillStyle = `hsla(${nodeHue}, 100%, 58%, ${0.18 + node.halo * 0.12})`
        traceCircle(node, r * (2 + node.halo * 1.2))
        ctx.fill()

        ctx.fillStyle = `hsla(${nodeHue}, 100%, 68%, ${0.68 + node.halo * 0.12})`
        traceCircle(node, r * 1.05)
        ctx.fill()

        ctx.strokeStyle = `hsla(${nodeHue}, 100%, 78%, ${0.09 + node.halo * 0.08})`
        ctx.lineWidth = 0.34
        traceCircle(node, r + 1 + node.halo * 1.5)
        ctx.stroke()
      }
    } else {
      // Gradient glow with a core and a ring.
      const compact = profile.isCompact
      if (idleNodes.length > 0) {
        // One glow gradient in unit space serves every idle node: the canvas
        // transform scales it to each node's radius, so the gradient is built
        // once per frame instead of once per node.
        const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 1)
        glow.addColorStop(0, `hsla(${idleHue}, 100%, 62%, ${compact ? 0.24 : 0.3})`)
        glow.addColorStop(0.65, `hsla(${idleHue}, 100%, 52%, ${compact ? 0.16 : 0.2})`)
        glow.addColorStop(1, 'rgba(0,10,20,0)')
        ctx.fillStyle = glow
        for (let i = 0; i < idleNodes.length; i++) {
          const node = idleNodes[i]
          const gR = nodeRadius(node) * (compact ? 1.7 : 1.9)
          ctx.setTransform(dpr * gR, 0, 0, dpr * gR, dpr * node.x, dpr * node.y)
          ctx.beginPath()
          ctx.arc(0, 0, 1, 0, TAU)
          ctx.fill()
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

        ctx.fillStyle = `hsla(${idleHue}, 100%, ${compact ? 70 : 60}%, ${compact ? 0.62 : 0.6})`
        traceCircles(idleNodes, 1)
        ctx.fill()

        ctx.strokeStyle = `hsla(${idleHue}, 100%, 76%, ${compact ? 0.12 : 0.18})`
        ctx.lineWidth = compact ? 0.38 : 0.45
        traceCircles(idleNodes, 1, compact ? 1.2 : 1.6)
        ctx.stroke()
      }
      for (let i = 0; i < litNodes.length; i++) {
        const node = litNodes[i]
        const r = nodeRadius(node)
        const nodeHue = 180 + hueShift + node.halo * 60
        const gR = r * (compact ? 1.7 + node.halo * 1.8 : 1.9 + node.halo * 2.6)
        const g = ctx.createRadialGradient(node.x, node.y, 0, node.x, node.y, gR)
        g.addColorStop(0, `hsla(${nodeHue}, 100%, 62%, ${compact ? 0.24 + node.halo * 0.12 : 0.3 + node.halo * 0.2})`)
        g.addColorStop(0.65, `hsla(${nodeHue}, 100%, 52%, ${compact ? 0.16 + node.halo * 0.1 : 0.2 + node.halo * 0.18})`)
        g.addColorStop(1, 'rgba(0,10,20,0)')
        ctx.fillStyle = g
        traceCircle(node, gR)
        ctx.fill()

        ctx.fillStyle = `hsla(${nodeHue}, 100%, ${compact ? 70 : 60}%, ${compact ? 0.62 + node.halo * 0.14 : 0.6 + node.halo * 0.2})`
        traceCircle(node, r)
        ctx.fill()

        ctx.strokeStyle = `hsla(${nodeHue}, 100%, 76%, ${compact ? 0.12 + node.halo * 0.1 : 0.18 + node.halo * 0.25})`
        ctx.lineWidth = compact ? 0.38 : 0.45
        traceCircle(node, r + (compact ? 1.2 : 1.6) + node.halo * (compact ? 1.9 : 3.4))
        ctx.stroke()
      }
    }
  }

  const drawFrame = (now: number) => {
    if (!profile) return
    const time = now * 0.0012
    // The hue drifts from cyan toward magenta as the page scrolls.
    const hueShift = scrollProgress * 150
    stepPointer(profile, now)

    // The decay factors are tuned for 60fps frames. Throttled profiles skip
    // frames, so the decay is scaled by the time that actually passed.
    const decayDt = lastDecayTime === 0 ? 1 : clamp((now - lastDecayTime) / 16.67, 0.25, 4)
    lastDecayTime = now
    ripple.strength *= Math.pow(profile.isCompact ? 0.87 : 0.95, decayDt)

    // The simulation also runs on covered frames, so the graph is in the
    // state it would have reached when the canvas is uncovered.
    simulate(profile, time, decayDt)
    if (covered) return

    ctx.fillStyle = backdrop
    ctx.fillRect(0, 0, w, h)
    paintGrid(profile, time, hueShift)
    paintEdges(profile, hueShift)
    paintNodes(profile, hueShift)
  }

  const animate = (now: number) => {
    frameId = clock.request(animate)

    // Profiles below 60fps skip display frames, except for 400ms after a
    // click so that the ripple plays at the display's rate.
    if (frameInterval > 0 && now > interactionBurstEnd && now - lastFrameTime < frameInterval) return
    lastFrameTime = now
    drawFrame(now)
  }

  const start = () => {
    if (!frameId && !hidden && !disposed && profile) frameId = clock.request(animate)
  }

  const stop = () => {
    if (frameId) clock.cancel(frameId)
    frameId = 0
  }

  return {
    resize(width, height, next) {
      const oldW = w
      const oldH = h
      const areaRatio = oldW > 0 && oldH > 0 ? (width * height) / (oldW * oldH) : 1
      const rebuild =
        profile === null ||
        !sameProfile(profile, next) ||
        Math.abs(width - oldW) > 160 ||
        Math.abs(height - oldH) > 120 ||
        areaRatio < 0.72 ||
        areaRatio > 1.38

      w = width
      h = height
      profile = next
      dpr = next.dpr
      frameInterval = next.targetFps >= 60 ? 0 : 1000 / next.targetFps
      lastFrameTime = 0
      resizeCanvas()

      if (rebuild) {
        graph = buildGraph(w, h, next)
      } else {
        // A small resize keeps the graph and moves its nodes in proportion.
        const sx = w / oldW
        const sy = h / oldH
        for (const node of graph.nodes) {
          node.anchorX = clamp(node.anchorX * sx, 32, w - 32)
          node.anchorY = clamp(node.anchorY * sy, 32, h - 32)
          node.baseX = clamp(node.baseX * sx, 36, w - 36)
          node.baseY = clamp(node.baseY * sy, 36, h - 36)
          node.x = clamp(node.x * sx, 24, w - 24)
          node.y = clamp(node.y * sy, 24, h - 24)
        }
      }
      start()
    },
    setPointer(x, y) {
      pointer.x = x
      pointer.y = y
      pointer.inViewport = true
    },
    pointerLeave() {
      pointer.inViewport = false
    },
    interact(x, y) {
      if (!profile) return
      const now = clock.now()
      // A tap reaches the page as both a pointerdown and a touchstart, and
      // Background.tsx reports each. Ignore the repeat.
      const repeatWindow = profile.isPhone ? 90 : 150
      if (now - lastInteraction.time < repeatWindow && Math.hypot(x - lastInteraction.x, y - lastInteraction.y) < 18) return

      lastInteraction.x = x
      lastInteraction.y = y
      lastInteraction.time = now
      pointer.x = x
      pointer.y = y
      pointer.inViewport = !profile.isPhone
      pointer.boostUntil = profile.isPhone ? now + 220 : 0
      pointer.velocity = Math.max(pointer.velocity, profile.isPhone ? 320 : profile.isCompact ? 260 : 120)
      startRipple(profile, x, y)
      interactionBurstEnd = now + 400
      lastFrameTime = 0
      drawFrame(now)
    },
    endInteraction() {
      if (!profile?.isPhone) return
      pointer.inViewport = false
    },
    setGyro(x, y) {
      gyro.x = x
      gyro.y = y
    },
    setScrollProgress(progress) {
      scrollProgress = progress
    },
    setCovered(next) {
      covered = next
    },
    setHidden(next) {
      hidden = next
      if (hidden) {
        stop()
      } else {
        lastFrameTime = 0
        start()
      }
    },
    inspect,
    dispose() {
      disposed = true
      stop()
    },
  }
}

/** Route one protocol message onto a renderer. Shared by the worker and the inline fallback. */
export function applyMessage(renderer: BackgroundRenderer, message: BackgroundMessage) {
  switch (message.type) {
    case 'resize':
      renderer.resize(message.width, message.height, message.profile)
      break
    case 'pointer':
      renderer.setPointer(message.x, message.y)
      break
    case 'leave':
      renderer.pointerLeave()
      break
    case 'interact':
      renderer.interact(message.x, message.y)
      break
    case 'end':
      renderer.endInteraction()
      break
    case 'gyro':
      renderer.setGyro(message.x, message.y)
      break
    case 'scroll':
      renderer.setScrollProgress(message.progress)
      break
    case 'covered':
      renderer.setCovered(message.covered)
      break
    case 'hidden':
      renderer.setHidden(message.hidden)
      break
  }
}
