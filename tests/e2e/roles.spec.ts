import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { expectNoSeriousAxeViolations, withoutWebGL2 } from './helpers'

/**
 * Every role in the Journey section is a row with an island that opens the role's journey at /<id>. Back returns
 * to the row, a direct load opens the journey alone, the stops rail moves between roles without growing the
 * history, scrolling back up past a journey's start opens the previous role at its end, reduced motion stacks the
 * acts with the poster, and a missing WebGL2 context leaves posters in the rows.
 */
const portfolio = JSON.parse(readFileSync(new URL('../../src/content/portfolio.json', import.meta.url), 'utf8')) as {
  experiences: { id: string; company: string }[]
}
const roles = portfolio.experiences

const showRow = async (page: Page, id: string) => {
  await page.locator('#journey').scrollIntoViewIfNeeded()
  const row = page.locator(`#role-${id}`)
  await row.scrollIntoViewIfNeeded()
  return row
}

/**
 * Waits for a journey's world to draw its first frame (RoleJourney's data-ready). Headless runs draw with software
 * WebGL, which compiles a world's pipelines during that frame and can hold the page for seconds, so a test leaves a
 * journey only after it.
 */
const drawn = (page: Page, id: string) => expect(page.locator(`.role-journey--${id}`)).toHaveAttribute('data-ready', 'true', { timeout: 30_000 })

for (const [index, { id, company }] of roles.entries()) {
  test(`the ${company} row opens its journey and Back returns to the row`, async ({ page }) => {
    await page.goto('/')
    const row = await showRow(page, id)
    await expect(row.getByRole('heading', { name: company })).toBeVisible()
    await row.getByRole('button', { name: /explore the journey/i }).click()
    await expect(page).toHaveURL(new RegExp(`/${id}$`))
    await expect(page.locator('html')).toHaveClass(/roles-open/)
    await expect(page.locator(`.role-journey--${id}`)).toBeVisible()
    await expect(page.locator('.hero')).toBeHidden()
    await expect(page).toHaveTitle(new RegExp(company.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
    await drawn(page, id)
    await page.goBack()
    await expect(page).toHaveURL(/\/$/)
    await expect(page.locator('html')).not.toHaveClass(/roles-open/)
    await expect(page.locator(`#role-${id}`)).toBeInViewport()
  })

  test(`a direct load of /${id} opens the ${company} journey alone`, async ({ page }) => {
    await page.goto(`/${id}`)
    await expect(page.locator('html')).toHaveClass(/roles-open/)
    await expect(page.locator(`.role-journey--${id}`)).toBeVisible()
    await expect(page.locator('.roles__list')).toBeHidden()
    await expect(page.locator('#projects')).toBeHidden()
    await expect(page.getByRole('button', { name: /back/ })).toBeVisible()
  })

  test(`scrolling on past the ${company} journey leads to the next role, and back up leads to the previous`, async ({ page }) => {
    await page.goto(`/${id}`)
    const journey = page.locator(`.role-journey--${id}`)
    const next = journey.locator('.teardown__act--close .teardown__return')
    if (index < roles.length - 1) await expect(next).toContainText(roles[index + 1].company)
    else await expect(next).toContainText('return home')
    const previous = journey.locator('.role-journey__previous')
    if (index > 0) await expect(previous).toContainText(roles[index - 1].company)
    else await expect(previous).toHaveCount(0)
  })
}

test('the stops rail moves between roles without adding history entries', async ({ page }) => {
  const [first, second] = roles
  await page.goto('/')
  const row = await showRow(page, first.id)
  await row.getByRole('button', { name: /explore the journey/i }).click()
  await expect(page).toHaveURL(new RegExp(`/${first.id}$`))
  await drawn(page, first.id)
  await page.getByRole('navigation', { name: 'Other roles' }).getByRole('button', { name: second.company }).click()
  await expect(page).toHaveURL(new RegExp(`/${second.id}$`))
  await expect(page.locator(`.role-journey--${second.id}`)).toBeVisible()
  await drawn(page, second.id)
  await page.goBack()
  await expect(page).toHaveURL(/\/$/)
  await expect(page.locator('html')).not.toHaveClass(/roles-open/)
})

test('scrolling back up past a journey\'s start opens the previous role at its end', async ({ page }) => {
  const [first, second] = roles
  await page.goto(`/${second.id}`)
  await drawn(page, second.id)
  await page.mouse.move(400, 400)
  // Push steadily, because the hint's bar drains after half a second without input. Stop once the move starts
  // (roles-leaving). Phones scroll natively, so a push that continued would scroll back up the previous journey.
  const moving = () => page.evaluate((id) => document.documentElement.classList.contains('roles-leaving') || location.pathname !== `/${id}`, second.id)
  for (let i = 0; i < 30 && !(await moving()); i++) {
    await page.mouse.wheel(0, -150)
    await page.waitForTimeout(60)
  }
  await expect(page).toHaveURL(new RegExp(`/${first.id}$`), { timeout: 15_000 })
  await expect(page.locator(`.role-journey--${first.id}`)).toBeVisible()
  await expect.poll(() => page.evaluate(() => window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 4)).toBe(true)
})

test('Escape closes a role journey', async ({ page }) => {
  const { id } = roles[3]
  await page.goto('/')
  const row = await showRow(page, id)
  await row.getByRole('button', { name: /explore the journey/i }).click()
  await expect(page.locator('html')).toHaveClass(/roles-open/)
  await drawn(page, id)
  await page.keyboard.press('Escape')
  await expect(page).toHaveURL(/\/$/)
  await expect(page.locator('html')).not.toHaveClass(/roles-open/)
})

test('closing a journey returns the page to the offset it was opened from, and Forward opens it again', async ({ page }) => {
  const { id } = roles[2]
  await page.goto('/')
  const row = await showRow(page, id)
  const button = row.getByRole('button', { name: /explore the journey/i })
  await button.scrollIntoViewIfNeeded()
  // The sections above can still change height as they mount, so read the offset once it rests.
  await page.waitForTimeout(1000)
  const before = await page.evaluate(() => window.scrollY)
  await button.evaluate((el: HTMLElement) => el.click())
  await drawn(page, id)
  await page.goBack()
  await expect(page.locator('.role-journey')).toHaveCount(0)
  await expect(page.locator('html')).not.toHaveClass(/roles-arriving/)
  expect(Math.abs((await page.evaluate(() => window.scrollY)) - before)).toBeLessThanOrEqual(2)
  await page.goForward()
  await expect(page.locator(`.role-journey--${id}`)).toBeVisible()
})

test('Escape while a journey is opening closes it once it has opened', async ({ page }) => {
  const { id } = roles[1]
  await page.goto('/')
  const row = await showRow(page, id)
  await row.getByRole('button', { name: /explore the journey/i }).click()
  await page.keyboard.press('Escape')
  await expect(page).toHaveURL(/\/$/)
  await expect(page.locator('.role-journey')).toHaveCount(0)
  await expect(page.locator('html')).not.toHaveClass(/roles-(open|departing|leaving|arriving)/)
  await expect(row).toBeInViewport()
})

test('reduced motion shows posters in the rows and stacks a journey with every act reachable', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const { id } = roles[0]
  await page.goto('/')
  const row = await showRow(page, id)
  await expect(page.locator('.roles')).toHaveClass(/roles--static/)
  await expect(row.locator('.roles__island img')).toBeVisible()
  await row.getByRole('button', { name: /explore the journey/i }).click()
  const journey = page.locator(`.role-journey--${id}`)
  await expect(journey).toHaveClass(/teardown--static/)
  const last = journey.locator('.teardown__act--close .teardown__tags')
  await last.scrollIntoViewIfNeeded()
  await expect(last).toBeInViewport()
})

test('without WebGL2 the rows keep their posters', async ({ page }) => {
  await withoutWebGL2(page)
  await page.goto('/')
  const row = await showRow(page, roles[0].id)
  await expect(page.locator('.roles')).toHaveClass(/roles--static/)
  await expect(row.locator('.roles__island img')).toBeVisible()
})

test('the Journey section passes serious accessibility checks', async ({ page }) => {
  await page.goto('/')
  // The header fades in as it enters the viewport, and a check mid-fade measures its text at partial opacity. The
  // rows' worlds compiling under headless software WebGL can hold the page for seconds during the fade.
  await page.locator('#journey').scrollIntoViewIfNeeded()
  const header = page.locator('#journey > .section__header')
  await header.scrollIntoViewIfNeeded()
  await expect(header).toHaveCSS('opacity', '1', { timeout: 20_000 })
  await showRow(page, roles[0].id)
  await expectNoSeriousAxeViolations(page, '#journey')
})

test('a role journey passes serious accessibility checks', async ({ page }) => {
  await page.goto(`/${roles[3].id}`)
  await expect(page.locator('.role-journey')).toBeVisible()
  await expectNoSeriousAxeViolations(page, '.role-journey')
})
