import { expect, test } from '@playwright/test'
import { expectNoSeriousAxeViolations } from './helpers'

test('the go-to prompt finds work by technology and opens its journey', async ({ page, isMobile }) => {
  await page.goto('/')
  await expect(page.locator('.hero--ready')).toBeAttached()
  if (isMobile) {
    await page.getByRole('button', { name: 'Open navigation' }).click()
    await page.getByRole('button', { name: 'Search the site' }).click()
  } else await page.keyboard.press('/')
  const prompt = page.getByRole('dialog', { name: 'Go to' })
  await expect(prompt.getByRole('combobox')).toBeFocused()
  await expectNoSeriousAxeViolations(page)
  await page.keyboard.type('unreal')
  await expect(prompt.getByRole('option')).toHaveText([/Game Creation Society/])
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/gcs$/)
  await expect(prompt).toHaveCount(0)
})

test('a load at a section address lands on the section', async ({ page }) => {
  await page.goto('/#skills')
  await expect(page.locator('#skills')).toBeInViewport()
  await expect.poll(() => page.locator('#skills').evaluate((section) => Math.round(section.getBoundingClientRect().top))).toBeLessThan(120)
})

test('the page ends in the ASCII world with the contact details over it', async ({ page }) => {
  await page.goto('/#contact')
  const ending = page.locator('#contact')
  await expect(ending).toHaveClass(/ending--world/)
  await expect(ending.getByRole('heading', { name: 'Get in touch' })).toBeAttached()
  await expect(ending.getByRole('link', { name: /@/ })).toHaveAttribute('href', /^mailto:/)
  await expectNoSeriousAxeViolations(page)
  await ending.getByRole('button', { name: 'message' }).click()
  await expect(page.getByRole('dialog', { name: 'Contact form' })).toBeVisible()
})

test('Back during a switch between roles still returns home', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.hero--ready')).toBeAttached()
  await page.evaluate(() => document.querySelector('#journey')?.scrollIntoView())
  await page.locator('[data-journey="scottylabs-ai"]').evaluate((button: HTMLElement) => button.click())
  await expect(page).toHaveURL(/\/scottylabs-ai$/)
  await page.getByRole('navigation', { name: 'Other roles' }).getByRole('button', { name: 'CMUMaps' }).click()
  await page.goBack()
  await expect(page.locator('html')).not.toHaveClass(/roles-open/)
  await expect(page).toHaveURL(/\/$/)
})
