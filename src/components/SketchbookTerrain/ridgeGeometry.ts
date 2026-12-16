import { MAX_PITCH } from '../ridgeProfile'

/** The drawing, note handles and pointer all use the same 1200 × 800 sheet. */
export const spacing = (notes: number[]) => 1008 / (notes.length - 1)
export const xAt = (notes: number[], i: number) => 96 + spacing(notes) * i
/** Height of a pitch on the sheet. The scale spans 238 units, from the lowest pitch at 448. */
export const yAt = (pitch: number) => 448 - 238 * pitch / MAX_PITCH
export const range = (n: number) => Array.from({ length: n }, (_, i) => i)

/** Fixed grain so that moving one peak leaves the others undisturbed. */
export function scatter(i: number) {
  const value = Math.sin(137.3 * i + 47.7) * 43758.5453
  return value - Math.floor(value)
}

export const point = (x: number, y: number) => `${x.toFixed(1)} ${y.toFixed(1)}`
export const SHORE = 536

/** Cut a shallow, off-centre pass into each interval. Keep the exact pitch at either end. */
export function skyline(notes: number[]) {
  const gap = spacing(notes)
  const first = yAt(notes[0])
  let line = `M-30 ${first + 76}l39-14 17-18 12 1 19-23 8 6 15-19L96 ${first}`
  for (let i = 1; i < notes.length; i++) {
    const from = yAt(notes[i - 1]), to = yAt(notes[i])
    const pass = .32 + scatter(i) * .36
    const dip = Math.min(50, gap * .29) * (.56 + scatter(19 * i) * .6)
    for (let j = 1; j <= 24; j++) {
      const t = j / 24
      const depth = Math.min(t / pass, (1 - t) / (1 - pass))
      const stone = (scatter(i * 37 + j) - .5) * 8 + (scatter(i * 13 + (j >> 2)) - .5) * 13
      const y = from + (to - from) * t + (dip * depth + stone * Math.min(1, depth * 5))
      line += 'L' + point(xAt(notes, i - 1) + gap * t, y)
    }
  }
  return line + `l16 12 7-2 19 19 3-4 10 13 8-1 21 17 38 14V${SHORE}H-30Z`
}

/**
 * Streaks of shadow, light and snow fan out from each summit. The two sides of a cut
 * share their bends and taper to a point. Clip the combined inks at the skyline.
 */
export function rockCuts(notes: number[]) {
  let shade = '', light = '', snow = '', hatch = ''
  const width = Math.min(spacing(notes), 175)
  notes.forEach((pitch, i) => {
    const x = xAt(notes, i), y = yAt(pitch)
    const seed = 173 * i, height = SHORE - y
    const lean = (scatter(seed) - .72) * .49
    const cap = Math.max(0, 403 - y)
    const cut = (k: number, side: number, start: number, length: number, breadth: number) => {
      const slope = (lean + side) * width / 140
      const at = (drop: number, offset = 0) => point(x + slope * drop + offset, y + drop)
      let front = '', back = ''
      for (let n = 1; n < 8; n++) {
        const t = n / 8, drop = start + length * t
        const tooth = (scatter(seed + k * 23 + n) - .5) * Math.min(width * .12, length * .26)
        const spread = breadth * (1 - t) * (.45 + scatter(seed + k * 31 + n))
        front += 'L' + at(drop, tooth - spread)
        back = 'L' + at(drop, tooth + spread) + back
      }
      return 'M' + at(start) + front + 'L' + at(start + length) + back + 'Z'
    }
    shade += cut(1, -.42, -9, height * 1.2, width * .42) + cut(2, -1.04, 8, height * .83, width * .14)
    light += cut(3, .69, -14, height * .95, width * .26) + cut(4, 1.45, 0, height * .53, width * .14)
    for (let k = 0; k < 5; k++) {
      const angle = .15 + k * .25, length = height * (.32 + scatter(seed + k) * .45)
      light += cut(21 + k, angle, 14, length, width * .07)
    }
    if (cap > 4) {
      for (let k = 0; k < 9; k++) {
        const side = (k - 3) * .34
        snow += cut(k + 8, side, -3, cap * (.27 + scatter(seed + k) * .62), Math.min(width * .13, cap * .22))
      }
    }
    // Closely spaced gouge marks follow the shaded slope in small groups.
    for (let k = 0; k < 7; k++) {
      const drop = height * (.14 + .53 * scatter(seed + k * 3))
      const offset = width * (.05 + scatter(seed + k * 5) * .65)
      for (let j = 0; j < 5; j++) {
        const run = 5 + scatter(seed + k * 11 + j) * 34
        const dx = (lean - .77) * run
        hatch += 'M' + point(x - offset + j * 4, y + drop + scatter(j + k) * 16) +
          'l' + point(dx, run) + 'l' + point(1.3 - dx, -run) + 'Z'
      }
    }
  })
  return { shade, light, snow, hatch }
}

/** Broken horizontal brush strokes on the water. */
export function ripples(seed: number, count: number, center: number, spread: number, depth: number) {
  return range(count).map(i => {
    const t = (i + .5) / count, k = seed + i * 13
    const x = center + (scatter(k) - .5) * spread * (.62 + t)
    const y = SHORE + 3 + depth * t ** 1.5
    const w = (7 + scatter(k + 1) * 70) * (.45 + t)
    return 'M' + point(x - w / 2, y) + 'l' + point(w * .63, -1.3 * t) + 'l' + point(w * .37, 1) + 'l' + point(-w * .85, t * 1.9) + 'Z'
  }).join('')
}
