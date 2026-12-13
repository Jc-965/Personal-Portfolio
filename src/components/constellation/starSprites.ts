import type { Star } from './star.ts'

export type StarLook = {
  archetype: number
  scale: number
  rotation: number
  twinklePhase: number
  twinkleSpeed: number
}

// A star's look is derived from a hash of its identity, so every browser draws
// it the same way and nothing extra is stored in the database. The cache is a
// WeakMap because star objects are replaced on every update: the replacement
// hashes to the same look, and the old entry is collected with its star.
const starLookCache = new WeakMap<Star, StarLook>()

export function getStarLook(star: Star): StarLook {
  const cached = starLookCache.get(star)
  if (cached) return cached

  const seedSource = star.key ?? star.visitId ?? `${star.timestamp}-${star.color}`
  // 32-bit FNV-1a.
  let hash = 2166136261
  for (let i = 0; i < seedSource.length; i++) {
    hash ^= seedSource.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  hash >>>= 0
  const rand = (shift: number) => ((hash >>> shift) & 1023) / 1023

  const look: StarLook = {
    archetype: (hash >>> 2) & 3,
    scale: 0.82 + rand(4) * 0.45,
    rotation: rand(12) * Math.PI,
    twinklePhase: rand(18) * Math.PI * 2,
    twinkleSpeed: 0.0006 + rand(23) * 0.001,
  }
  starLookCache.set(star, look)
  return look
}

const SPRITE_SIZE = 64
const MEGA_SPRITE_SIZE = 112

// Star sprites, keyed by colour, archetype, and size class. Each is drawn once
// with its gradients and spikes and then copied with drawImage, which costs
// far less than drawing a gradient per star per frame.
const starSpriteCache = new Map<string, HTMLCanvasElement>()

export function getStarSprite(color: string, archetype: number, isMega: boolean): HTMLCanvasElement | null {
  const cacheKey = `${color}|${archetype}|${isMega ? 'm' : 's'}`
  const cached = starSpriteCache.get(cacheKey)
  if (cached) return cached

  const size = isMega ? MEGA_SPRITE_SIZE : SPRITE_SIZE
  const sprite = document.createElement('canvas')
  sprite.width = size
  sprite.height = size
  const ctx = sprite.getContext('2d')
  if (!ctx) return null
  const center = size / 2

  const drawSpike = (angle: number, length: number, halfWidth: number, alpha: number) => {
    for (const direction of [0, Math.PI]) {
      ctx.save()
      ctx.translate(center, center)
      ctx.rotate(angle + direction)
      const grad = ctx.createLinearGradient(0, 0, length, 0)
      grad.addColorStop(0, '#ffffff')
      grad.addColorStop(0.3, color)
      grad.addColorStop(1, color + '00')
      ctx.globalAlpha = alpha
      ctx.fillStyle = grad
      ctx.beginPath()
      ctx.moveTo(0, -halfWidth)
      ctx.lineTo(length, 0)
      ctx.lineTo(0, halfWidth)
      ctx.closePath()
      ctx.fill()
      ctx.restore()
    }
    ctx.globalAlpha = 1
  }

  // Halo.
  const halo = ctx.createRadialGradient(center, center, 0, center, center, center)
  halo.addColorStop(0, color)
  halo.addColorStop(0.22, color + '55')
  halo.addColorStop(1, color + '00')
  ctx.fillStyle = halo
  ctx.beginPath()
  ctx.arc(center, center, center, 0, Math.PI * 2)
  ctx.fill()

  // Diffraction spikes. Regular stars use one of four archetypes, and mega
  // stars always get six heavy spikes.
  if (isMega) {
    for (let i = 0; i < 3; i++) {
      drawSpike((i * Math.PI) / 3, center * 0.94, center * 0.055, 0.9)
    }
  } else if (archetype === 0) {
    drawSpike(0, center * 0.95, center * 0.05, 0.9)
    drawSpike(Math.PI / 2, center * 0.95, center * 0.05, 0.9)
  } else if (archetype === 1) {
    drawSpike(0, center * 0.78, center * 0.055, 0.85)
    drawSpike(Math.PI / 2, center * 0.78, center * 0.055, 0.85)
    drawSpike(Math.PI / 4, center * 0.42, center * 0.04, 0.55)
    drawSpike((3 * Math.PI) / 4, center * 0.42, center * 0.04, 0.55)
  } else if (archetype === 2) {
    drawSpike(0, center * 0.72, center * 0.05, 0.8)
    drawSpike(Math.PI / 3, center * 0.72, center * 0.05, 0.8)
    drawSpike((2 * Math.PI) / 3, center * 0.72, center * 0.05, 0.8)
  } else {
    // Compact star: short spikes and a brighter halo.
    drawSpike(0, center * 0.5, center * 0.07, 0.7)
    drawSpike(Math.PI / 2, center * 0.5, center * 0.07, 0.7)
    const boost = ctx.createRadialGradient(center, center, 0, center, center, center * 0.5)
    boost.addColorStop(0, color + '66')
    boost.addColorStop(1, color + '00')
    ctx.fillStyle = boost
    ctx.beginPath()
    ctx.arc(center, center, center * 0.5, 0, Math.PI * 2)
    ctx.fill()
  }

  // Body and white core.
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.arc(center, center, size * (isMega ? 0.075 : 0.06), 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#ffffff'
  ctx.beginPath()
  ctx.arc(center, center, size * (isMega ? 0.045 : 0.032), 0, Math.PI * 2)
  ctx.fill()

  starSpriteCache.set(cacheKey, sprite)
  return sprite
}
