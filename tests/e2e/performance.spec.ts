import { expect, test } from '@playwright/test'
import sharp from 'sharp'

test('the ASCII opening rests after loading and redraws when the camera moves', async ({ page, isMobile }) => {
  await page.addInitScript(() => {
    const gl = WebGL2RenderingContext.prototype
    const draw = gl.drawArrays
    gl.drawArrays = function (...args) {
      const canvas = this.canvas
      if (canvas instanceof HTMLCanvasElement && canvas.classList.contains('hero__plot')) {
        canvas.dataset.paints = String(Number(canvas.dataset.paints || 0) + 1)
      }
      return draw.apply(this, args)
    }
  })
  await page.goto('/')
  const canvas = page.locator('.hero--ready .hero__plot')
  await expect(canvas).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(450)
  const restingPaints = async () => {
    const count = await canvas.getAttribute('data-paints')
    await page.waitForTimeout(400)
    expect(await canvas.getAttribute('data-paints')).toBe(count)
    return count
  }
  let atRest = await restingPaints()
  if (!isMobile) {
    await page.mouse.move(320, 210)
    await expect.poll(() => canvas.getAttribute('data-paints')).not.toBe(atRest)
    await page.waitForTimeout(1500)
    atRest = await restingPaints()
  }
  await page.evaluate(() => window.scrollTo({ top: 240, behavior: 'instant' }))
  await expect.poll(() => canvas.getAttribute('data-paints')).not.toBe(atRest)
})

test('the ASCII sunrise follows the mouse beyond the local glyph pull', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Touch scrolling does not steer the view.')
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto('/')
  const hero = page.locator('.hero--ready')
  await hero.evaluate(section => window.scrollTo({ top: section.getBoundingClientRect().height - innerHeight, behavior: 'instant' }))
  // Track the centre of the bright amber glyphs while the cursor and its
  // entire pull stay below this crop. Ignore small changes in antialiasing.
  const sunX = async () => {
    const clip = { x: 540, y: 220, width: 200, height: 180 }
    const image = await page.screenshot({ clip, scale: 'css' })
    const red = await sharp(image).extractChannel('red').raw().toBuffer()
    let sum = 0
    let count = 0
    for (let i = 0; i < red.length; i++) {
      if (red[i] <= 80) continue
      sum += i % clip.width
      count++
    }
    return sum / count
  }
  await page.mouse.move(100, 680)
  await page.waitForTimeout(1500)
  const start = await sunX()
  await page.mouse.move(1180, 680)
  await expect.poll(async () => start - await sunX()).toBeGreaterThan(8)
})

test('smooth scrolling wakes after idle for wheel input and navigation links', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Touch devices keep native scrolling.')
  await page.goto('/')
  await expect(page.locator('html')).toHaveClass(/lenis-active/)
  await page.waitForTimeout(1200)
  await page.mouse.wheel(0, 450)
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(300)
  await page.waitForTimeout(1500)
  const resting = await page.evaluate(() => window.scrollY)
  await page.mouse.wheel(0, 300)
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(resting + 200)
  await page.waitForTimeout(1500)
  await page.mouse.wheel(0, -150)
  await page.locator('.nav a[href="#top"]').click()
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeLessThan(2)
})

test('the cursor uses a small backing store and stops painting after leaving', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Touch devices use the native pointer.')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.addInitScript(() => {
    const original = CanvasRenderingContext2D.prototype.clearRect
    CanvasRenderingContext2D.prototype.clearRect = function (...args) {
      const canvas = this.canvas as HTMLCanvasElement
      if (canvas.className === 'cursor-canvas') canvas.dataset.paints = String(Number(canvas.dataset.paints || 0) + 1)
      return Reflect.apply(original, this, args)
    }
  })
  await page.goto('/')
  const cursor = page.locator('.cursor-canvas')
  await expect(cursor).toBeAttached()
  await expect(page.locator('.hero--ready')).toBeAttached()
  await page.mouse.move(400, 300)
  await expect.poll(() => cursor.evaluate((c: HTMLCanvasElement) => c.width * c.height)).toBeGreaterThan(100)
  await expect.poll(() => cursor.evaluate((c: HTMLCanvasElement) => c.width * c.height)).toBeLessThan(100_000)
  // A quick crossing must keep the lagging ring and trail inside the crop.
  await page.mouse.move(900, 450)
  await page.waitForTimeout(600)
  await expect.poll(() => cursor.evaluate((c: HTMLCanvasElement) => c.width * c.height)).toBeLessThan(100_000)
  await page.evaluate(() => document.dispatchEvent(new MouseEvent('mouseleave')))
  await page.waitForTimeout(1200)
  const paints = await cursor.getAttribute('data-paints')
  await page.waitForTimeout(400)
  expect(await cursor.getAttribute('data-paints')).toBe(paints)
  // Re-entering still starts the rotating reticle.
  await page.mouse.move(420, 320)
  await expect.poll(() => cursor.getAttribute('data-paints')).not.toBe(paints)
})

for (const [id, journeyArt] of [
  ['parkiwell', '/ParkiWell/hd/log.webp'],
  ['agoriai', '/Agoriai/chapter/screens/feed.webp'],
] as const) {
  test(`${id} defers journey artwork and fetches it on entry`, async ({ page }) => {
    test.setTimeout(60_000)
    const requested: string[] = []
    page.on('request', request => requested.push(new URL(request.url()).pathname))
    await page.goto('/')
    await page.locator('#projects').scrollIntoViewIfNeeded()
    const chapter = page.locator(`#project-${id}`)
    await chapter.evaluate(el => window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY, behavior: 'instant' }))
    await expect(chapter).toHaveClass(/is-gl/, { timeout: 30_000 })
    expect(requested).not.toContain(journeyArt)
    await chapter.locator('.teardown__open').click()
    await expect(page).toHaveURL(new RegExp(`/${id}$`))
    await expect.poll(() => requested).toContain(journeyArt)
    await expect(chapter).toHaveClass(/is-gl/)
  })
}

test('ParkiWell releases its distant canvas and rebuilds when approached again', async ({ page }) => {
  test.setTimeout(60_000)
  await page.goto('/')
  await page.locator('#projects').scrollIntoViewIfNeeded()
  const chapter = page.locator('#project-parkiwell')
  const approach = () => chapter.evaluate(el => window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY, behavior: 'instant' }))
  await approach()
  await expect(chapter).toHaveClass(/is-gl/, { timeout: 30_000 })
  await expect(chapter.locator('canvas')).toHaveCount(1)
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
  await expect(chapter.locator('canvas')).toHaveCount(0)
  await approach()
  await expect(chapter.locator('canvas')).toHaveCount(1)
  await expect.poll(() => chapter.locator('canvas').evaluate((c: HTMLCanvasElement) => c.width)).toBeGreaterThan(300)
  await expect(chapter).not.toHaveClass(/is-loading|is-dom/)
})
