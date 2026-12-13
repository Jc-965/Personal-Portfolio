// The merge algorithm, kept free of database access so it can be unit tested.

export const MERGE_THRESHOLD = 250
export const MEGA_STAR_COUNT = 10
// Closest two mega stars may be, as a fraction of the sky.
const MIN_MEGA_DISTANCE = 0.12
// The sky is divided into GRID_SIZE x GRID_SIZE cells to find its densest areas.
const GRID_SIZE = 15

const getWeight = (star) => star.isMega ? (star.mergedCount || 1) : 1

// A coordinate of exactly 1 belongs to the last cell.
const cellIndex = (coordinate) => Math.min(GRID_SIZE - 1, Math.floor(coordinate * GRID_SIZE))

/**
 * Replace a full sky with at most MEGA_STAR_COUNT mega stars. Each one sits at
 * the centre of one of the densest grid cells and takes the most common colour
 * there. Every other cell's stars are counted into the nearest mega star, so
 * the merged counts add up to the number of stars the batch stood for.
 */
export function calculateMegaStarsFromBatch(stars, timestamp = Date.now()) {
  if (stars.length < MEGA_STAR_COUNT) return []

  const density = new Map()

  for (const star of stars) {
    const key = `${cellIndex(star.x)},${cellIndex(star.y)}`
    const cell = density.get(key)
    if (cell) cell.push(star)
    else density.set(key, [star])
  }

  const cellData = Array.from(density.entries())
    .map(([key, cellStars]) => {
      const [gx, gy] = key.split(',').map(Number)
      return {
        key,
        x: (gx + 0.5) / GRID_SIZE,
        y: (gy + 0.5) / GRID_SIZE,
        stars: cellStars,
        count: cellStars.reduce((sum, star) => sum + getWeight(star), 0),
      }
    })
    .sort((a, b) => b.count - a.count)

  const megaStars = []
  const selectedCellKeys = new Set()

  // Take the densest cells first, skipping any that is too close to a mega
  // star already chosen.
  for (const cell of cellData) {
    if (megaStars.length >= MEGA_STAR_COUNT) break
    if (megaStars.some(star => Math.hypot(star.x - cell.x, star.y - cell.y) < MIN_MEGA_DISTANCE)) {
      continue
    }

    selectedCellKeys.add(cell.key)
    const colorCounts = new Map()
    for (const star of cell.stars) {
      colorCounts.set(star.color, (colorCounts.get(star.color) || 0) + getWeight(star))
    }
    const topColor = Array.from(colorCounts.entries())
      .sort((a, b) => b[1] - a[1])[0]?.[0] || '#00ffff'

    megaStars.push({
      x: cell.x,
      y: cell.y,
      color: topColor,
      // A mega star carries no message.
      message: '',
      timestamp,
      isMega: true,
      mergedCount: cell.count,
    })
  }

  for (const cell of cellData) {
    if (selectedCellKeys.has(cell.key) || megaStars.length === 0) continue

    let nearestIndex = 0
    let nearestDistance = Infinity
    megaStars.forEach((star, index) => {
      const distance = Math.hypot(star.x - cell.x, star.y - cell.y)
      if (distance < nearestDistance) {
        nearestDistance = distance
        nearestIndex = index
      }
    })
    megaStars[nearestIndex].mergedCount += cell.count
  }

  return megaStars
}
