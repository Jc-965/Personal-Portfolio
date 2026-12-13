import { expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

/** Fail on serious or critical axe violations in the page, or only inside `selector` when one is given. */
export const expectNoSeriousAxeViolations = async (page: Page, selector?: string) => {
  const builder = new AxeBuilder({ page })
  if (selector) builder.include(selector)
  const results = await builder.analyze()
  const blocking = results.violations.filter(({ impact }) => impact === 'serious' || impact === 'critical')
  expect(blocking, blocking.map(({ id, help }) => `${id}: ${help}`).join('\n')).toEqual([])
}

/** Make every canvas refuse a WebGL2 context, as a browser without WebGL2 does. Call before page.goto. */
export const withoutWebGL2 = (page: Page) =>
  page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...args: unknown[]) {
      if (type === 'webgl2') return null
      return Reflect.apply(getContext, this, [type, ...args])
    } as typeof getContext
  })

/**
 * Put the top of a project chapter's scroll track at the top of the viewport, where its arrival copy is shown.
 * scrollIntoViewIfNeeded alone would centre the tall #projects section deep inside a track.
 */
export const showChapterStart = async (page: Page, id: string) => {
  await page.locator('#projects').scrollIntoViewIfNeeded()
  const chapter = page.locator(`#project-${id}`)
  await chapter.evaluate((el) => window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY, behavior: 'instant' }))
  return chapter
}
