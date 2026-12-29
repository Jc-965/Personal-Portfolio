import { expect, test } from '@playwright/test'
import { expectNoSeriousAxeViolations, showChapterStart, withoutWebGL2 } from './helpers'

test('portfolio renders immediately with recruiter contact paths', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('h1.hero__name')).toContainText('Jesse Chen')
  // The contact links are in the footer.
  await expect(page.getByRole('link', { name: 'GitHub' })).toHaveAttribute('href', /github\.com/)
  await expect(page.getByRole('link', { name: 'LinkedIn' })).toHaveAttribute('href', /linkedin\.com/)
  await expect(page.locator('#contact').getByRole('button', { name: 'message' })).toBeVisible()

  await page.locator('#projects').scrollIntoViewIfNeeded()
  await expect(page.getByRole('heading', { name: 'Agoriai' })).toBeVisible()
})

test('keyboard navigation and the main page pass serious accessibility checks', async ({ page }) => {
  await page.goto('/')
  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused()
  await expectNoSeriousAxeViolations(page)
})

test('case-study pages render canonical project content and pass accessibility checks', async ({ page }) => {
  await page.goto('/projects/agoriai/')
  await expect(page.getByRole('heading', { level: 1, name: 'Agoriai' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Why it exists' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Contact' })).toHaveAttribute('href', 'mailto:jcchen54@gmail.com')
  await expectNoSeriousAxeViolations(page)
})

test('first load does not fetch constellation, sketchbook, or project feature chunks', async ({ page }) => {
  const requested: string[] = []
  page.on('request', (request) => requested.push(request.url()))
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(1200)

  // RolesSection requests the roles stage chunk and the three.js chunk in an
  // idle period after the load event, so the first scroll does not wait for
  // them. It boots the stage once the page has gone quiet, more than two
  // seconds after the load event and so after this window. Every other feature
  // chunk below the fold waits for a scroll.
  expect(requested.some((url) => /Sketchbook|firebase|Constellation|TeardownCanvas|ChapterCanvas|\/ParkiWell\/hd\/|\/(Agoriai|Tarocchi|MyCommunity)\/chapter\/|\/roles\//.test(url))).toBe(false)
})

test('the sketchbook guide can be skipped, reopened and completed without leaving the valley', async ({ page, isMobile }) => {
  await page.route('**/api/sketch-visit', route => route.fulfill({ json: { count: 1 } }))
  await page.goto('/')
  // The load event can come before React has attached the key listener.
  await expect(page.locator('.hero--ready')).toBeAttached()
  for (const key of ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a']) {
    await page.keyboard.press(key)
  }
  const book = page.getByRole('dialog', { name: 'Interactive sketchbook', exact: true })
  const button = (name: string) => book.getByRole('button', { name, exact: true })
  await expect(book.locator('.sketchbook-scene--visible')).toBeVisible({ timeout: 15_000 })
  // A first visit is asked about sound before the guide opens. The answer is saved, and the guide follows.
  const soundAsk = book.getByRole('dialog', { name: 'Enable sound?' })
  await expect(soundAsk.getByRole('button')).toHaveText([/Nature and music/, /Nature only/, /No sound/])
  await expect(button('Nature and music')).toBeFocused()
  await expect(book.getByRole('dialog', { name: 'Shape the hills' })).toHaveCount(0)
  await button('No sound').click()
  await expect(soundAsk).toHaveCount(0)
  expect(await page.evaluate(() => localStorage.getItem('sketchbook-sound'))).toBe('off')
  const guide = book.getByRole('dialog', { name: 'Shape the hills' })
  await expect(guide.getByText(isMobile ? /Pinch to zoom/ : /Scroll to zoom/)).toBeVisible()
  await button('Skip intro').click()
  // The tools are hidden while the guide is open, so the sound buttons can be read once it closes.
  await expect(button('Nature sounds')).toHaveAttribute('aria-pressed', 'false')
  await button('Guide').click()
  await button('Next').click()
  await expect(book.getByRole('heading', { name: 'Take a walk' })).toBeVisible()
  await expect(book.locator('.guide-notes')).toContainText(isMobile ? 'walk button' : '↑ ↓')
  await expect(book.locator('.guide-notes')).toContainText(isMobile ? 'steer' : 'Shift')
  await button('Next').click()
  await expect(book.getByRole('heading', { name: 'Play the ridge' })).toBeVisible()
  await button('Next').click()
  await button('Start sketching').click()
  const viewpoint = book.getByTitle('Change viewpoint')
  await viewpoint.click()
  await expect(viewpoint).toHaveText(/ridge table/i)
  if (isMobile) await button('Explore').tap()
  else {
    await page.keyboard.press('Tab')
    await expect(button('Sculpt')).toHaveAttribute('aria-pressed', 'true')
    await page.keyboard.press('m')
  }
  await expect(button('Explore')).toHaveAttribute('aria-pressed', 'true')
  if (isMobile) await expect(button('Hold to walk')).toBeVisible()
  const perch = book.getByTitle('Change perch')
  await perch.click()
  await expect(perch).toHaveText(/water edge/i)
  await button('Photo').click()
  const photos = book.locator('.sketch-photo-card__image')
  await expect(photos).toHaveCount(2)
  expect(await photos.evaluateAll(images => {
    const [first, second] = images as HTMLImageElement[]
    return first.src.startsWith('data:image/png') && second.src.startsWith('data:image/png') && first.src !== second.src
  })).toBe(true)
  const download = page.waitForEvent('download')
  await button('Save selected as postcard').click()
  expect((await download).suggestedFilename()).toMatch(/postcard.*\.png$/)
  await button('Close photos').click()
  await expect(perch).toHaveText(/water edge/i)
  await button('Back to portfolio').click()
  await expect(book).toHaveCount(0)
  await expect(page.locator('#root')).not.toHaveAttribute('inert')
})

test('every project is told as a chapter without case-study links', async ({ page }) => {
  await page.goto('/')
  const chapter = await showChapterStart(page, 'parkiwell')
  const projects = page.locator('#projects')
  await expect(chapter.getByRole('heading', { name: 'ParkiWell', exact: true })).toBeVisible()
  await expect(projects.locator('a[href^="/projects/"]')).toHaveCount(0)
  for (const id of ['parkiwell', 'agoriai', 'tarocchi', 'mycommunity']) await expect(projects.locator(`#project-${id}`)).toHaveClass(/teardown/)
})

test('the toolkit terminal keeps its height while the opening command types', async ({ page }) => {
  await page.goto('/')
  await page.locator('#skills').scrollIntoViewIfNeeded()
  const terminal = page.locator('.toolkit__terminal')
  await expect(terminal).toBeVisible()
  const before = (await terminal.boundingBox())!.height
  // The prompt appears once the intro has typed and printed the skills tree.
  await expect(page.locator('.toolkit__form')).toBeVisible({ timeout: 10_000 })
  const after = (await terminal.boundingBox())!.height
  expect(Math.abs(after - before)).toBeLessThanOrEqual(1)
})

test('short landscape keeps the hero introduction in the viewport', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 })
  await page.goto('/')
  // The claim is the last line of hero copy, so if it fits, all of it fits.
  const claim = page.locator('.hero__claim')
  await expect(claim).toBeInViewport()
  const bounds = await claim.boundingBox()
  expect(bounds!.y).toBeGreaterThan(76)
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(390)
  await expect(page.locator('.hero__copy')).not.toHaveAttribute('inert')
})

test('reduced motion uses a single-screen opening and reachable content', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  const height = await page.locator('.hero').evaluate(el => el.getBoundingClientRect().height)
  expect(height).toBeLessThanOrEqual(Math.max(page.viewportSize()!.height, 620))
  await expect(page.locator('.hero__claim')).toBeInViewport()
  await page.locator('#journey').scrollIntoViewIfNeeded()
  await expect(page.getByRole('heading', { name: 'Engineering and research experience' })).toBeVisible()
})

test('a missing WebGL context leaves a readable, usable landing page', async ({ page }) => {
  await withoutWebGL2(page)
  await page.goto('/')
  await expect(page.locator('.hero')).toHaveClass(/hero--fallback/)
  await expect(page.locator('.hero__claim')).toBeInViewport()
  await expect(page.locator('.hero__copy')).not.toHaveAttribute('inert')
})

test('the ParkiWell teardown keeps its whole story in the DOM', async ({ page }) => {
  await page.goto('/')
  const chapter = await showChapterStart(page, 'parkiwell')
  await expect(chapter.getByRole('heading', { name: 'ParkiWell', exact: true })).toBeVisible()
  for (const text of [
    'A mobile health application for people with Parkinson’s disease.',
    '48-point minimum touch targets',
    'Medication schedule',
    'Automatic sync when connectivity returns',
    'Offline symptom and medication tracking',
    'Motion coach, in development',
    'Release planned for iOS and Android.',
  ]) await expect(chapter).toContainText(text)
  await expect(chapter.getByRole('link', { name: /parkiwell\.com/ })).toHaveAttribute('href', 'https://parkiwell.com')
})

test('the phone opens the ParkiWell journey and Back returns to the home preview', async ({ page }) => {
  await page.goto('/')
  const chapter = await showChapterStart(page, 'parkiwell')
  await chapter.getByRole('button', { name: /open the teardown/ }).click()
  await expect(page).toHaveURL(/\/parkiwell$/)
  await expect(page.locator('html')).toHaveClass(/journey-open/)
  await expect(chapter).toHaveClass(/teardown--journey/)
  await expect(page.locator('#journey')).toBeHidden()
  await page.goBack()
  await expect(page).toHaveURL(/\/$/)
  await expect(page.locator('html')).not.toHaveClass(/journey-open/)
  await expect(chapter).toHaveClass(/teardown--preview/)
})

test('a direct load of /parkiwell opens the journey with only the chapter shown', async ({ page }) => {
  await page.goto('/parkiwell')
  await expect(page.locator('html')).toHaveClass(/journey-open/)
  await expect(page.locator('#project-parkiwell')).toHaveClass(/teardown--journey/)
  await expect(page.locator('.hero')).toBeHidden()
  await expect(page.getByRole('button', { name: /back/ })).toBeVisible()
})

test('focus on a teardown link scrolls the journey to its close act', async ({ page }) => {
  await page.goto('/parkiwell')
  const chapter = page.locator('#project-parkiwell')
  const link = chapter.getByRole('link', { name: /parkiwell\.com/ })
  await link.focus()
  await expect(chapter).toHaveAttribute('data-act', 'close')
  await expect(link).toBeInViewport()
})

test('without WebGL2 the teardown keeps its pin and shows the DOM stage', async ({ page }) => {
  await withoutWebGL2(page)
  await page.goto('/')
  await page.locator('#projects').scrollIntoViewIfNeeded()
  const chapter = page.locator('#project-parkiwell')
  await chapter.scrollIntoViewIfNeeded()
  await expect(chapter).toHaveClass(/is-dom/)
  await expect(chapter.locator('.teardown__dom-stage .phone-frame.is-active img')).toBeVisible()
  expect(await chapter.locator('.teardown__stage').evaluate((el) => getComputedStyle(el).position)).toBe('sticky')
})

test('reduced motion stacks the teardown with every act reachable', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await page.locator('#projects').scrollIntoViewIfNeeded()
  const chapter = page.locator('#project-parkiwell')
  await expect(chapter).toHaveClass(/teardown--static/)
  expect(await chapter.locator('.teardown__stage').evaluate((el) => getComputedStyle(el).position)).not.toBe('sticky')
  // The home preview stacks the arrival alone, and the open button leads to the stack of every act.
  await chapter.getByRole('button', { name: /open the teardown/ }).click()
  await expect(page).toHaveURL(/\/parkiwell$/)
  const close = chapter.getByText('Release planned for iOS and Android.')
  await close.scrollIntoViewIfNeeded()
  await expect(close).toBeInViewport()
})

test('the teardown chapter passes serious accessibility checks', async ({ page }) => {
  await page.goto('/')
  await page.locator('#projects').scrollIntoViewIfNeeded()
  await page.locator('#project-parkiwell').scrollIntoViewIfNeeded()
  await expectNoSeriousAxeViolations(page, '#project-parkiwell')
})

test('the ASCII gateway opens a playable ridge that becomes a trail', async ({ page, isMobile }) => {
  test.setTimeout(60_000)
  await page.route('**/api/sketch-visit', route => route.fulfill({ json: { count: 1 } }))
  const samples: string[] = []
  page.on('request', r => { if (r.url().includes('clarinet.mp3')) samples.push(r.url()) })
  await page.goto('/')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const gate = button('Open Jesse’s sketchbook')
  if (isMobile) await gate.tap()
  else await gate.click()
  await button('Skip animation').click()
  // Without sound, the lofi piece does not fetch the clarinet samples that this test counts below.
  await button('No sound').click({ timeout: 15_000 })
  await button('Skip intro').click()
  await expect(button('Undo')).toBeDisabled()
  const { width, height } = page.viewportSize()!
  if (isMobile) {
    await page.touchscreen.tap(width * .7, height * .62)
    await expect(button('Undo')).toBeEnabled()
    await button('Undo').tap()
  } else {
    await page.mouse.move(width * .62, height * .67)
    await page.mouse.down()
    await expect(button('Undo')).toBeEnabled()
    await page.mouse.up()
    await button('Undo').click()
    await expect(button('Redo')).toBeEnabled()
    await button('Redo').click()
  }
  await button('Ridgeline').click()
  await expect(page.getByRole('slider')).toHaveCount(8)
  const peak = page.getByRole('slider', { name: 'Peak 1' })
  if (isMobile) await page.touchscreen.tap(width * .08, height * .24)
  else {
    await page.mouse.move(width * .08, height * .24)
    await page.mouse.down()
    await page.mouse.move(width * .92, height * .54)
    await page.mouse.up()
    await expect(page.getByRole('slider', { name: 'Peak 4' })).toHaveValue('11')
  }
  // The press starts above the highest pitch, so the first peak is held at the top of the scale.
  await expect(peak).toHaveValue('19')
  await button('Undo').click()
  await expect(peak).toHaveValue('5')
  await peak.press('ArrowUp')
  await expect(peak).toHaveAttribute('aria-valuetext', 'G3')
  expect(samples).toHaveLength(0)
  await button('Play clarinet').click()
  await expect(page.locator('.ridge-note[data-playing]')).toHaveCount(1)
  expect(samples).toHaveLength(1)
  await button('Stop').click()
  await expect(page.locator('.ridge-note[data-playing]')).toHaveCount(0)
  await button('Walk ridge').click()
  await expect(page.getByTitle('Change perch')).toHaveText(/your ridge/i)
  await button('Visit fern trail').click()
  await expect(page.getByTitle('Change perch')).toHaveText(/fern trail/i)
  await button('Back to portfolio').click()
  await expect(page.locator('#root')).not.toHaveAttribute('inert')
  if (!isMobile) await expect(gate).toBeFocused()
  expect(await page.evaluate(() => localStorage.getItem('sketchbook-ridge'))).toBe('v3:687ca573')
})

test('the hidden terminal directory still plays without WebGL', async ({ page }) => {
  await withoutWebGL2(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await page.locator('#skills').scrollIntoViewIfNeeded()
  const prompt = page.locator('#toolkit-input')
  await prompt.fill('ls -a')
  await prompt.press('Enter')
  await page.getByRole('button', { name: '.sketchbook/' }).click()
  await expect(page.getByText('Skip animation')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Play clarinet' })).toBeVisible()
  const peak = page.getByRole('slider', { name: 'Peak 1' })
  await peak.press('ArrowUp')
  await expect(peak).toHaveValue('6')
  await page.getByRole('button', { name: 'Reset' }).click()
  await expect(peak).toHaveValue('5')
  expect(await page.evaluate(() => localStorage.getItem('sketchbook-ridge'))).toBeFalsy()
  await page.getByRole('button', { name: 'Back to portfolio' }).click()
  await expect(page.locator('#root')).not.toHaveAttribute('inert')
  await expect(prompt).toBeInViewport()
})
