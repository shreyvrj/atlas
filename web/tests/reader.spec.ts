import { expect, test, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

const entry = (page: Page) => page.getByLabel('Search the archive')
const pageNumber = (page: Page) => page.getByLabel('Page number')
const ready = async (page: Page) => {
  await page.goto('./')
  await expect(page.locator('.highlight')).toBeVisible()
}

async function checkInk(page: Page) {
  // A missing JBIG2 decoder can leave a valid-looking highlight on a blank canvas.
  const ink = await page.locator('canvas').evaluate((node: HTMLCanvasElement) => {
    const bounds = node.getBoundingClientRect()
    const box = document.querySelector('.highlight')!.getBoundingClientRect()
    const sx = node.width / bounds.width,
      sy = node.height / bounds.height
    const pixels = node
      .getContext('2d')!
      .getImageData(
        (box.left - bounds.left) * sx,
        (box.top - bounds.top) * sy,
        box.width * sx,
        box.height * sy,
      ).data
    let dark = 0
    for (let i = 0; i < pixels.length; i += 4) if (pixels[i] < 100) dark++
    return (4 * dark) / pixels.length
  })
  expect(ink).toBeGreaterThan(0.01)
}

test('opens on a legible, correctly positioned passage and navigates the scan', async ({
  page,
}) => {
  await ready(page)
  await expect(entry(page)).toBeEditable()
  await expect(pageNumber(page)).toHaveValue('44')
  await expect(page.locator('.hit').first()).toContainText('27 hours')
  await expect(page.getByLabel('Open original NASA PDF')).toHaveAttribute(
    'href',
    /nasa.gov.*#page=44$/,
  )
  await checkInk(page)
  await page.getByLabel('Next page').click()
  await expect(pageNumber(page)).toHaveValue('45')
  await expect(page.locator('.highlight')).toHaveCount(0)
  await page.getByLabel('Back to match').click()
  await expect(pageNumber(page)).toHaveValue('44')
  await page.getByLabel('Previous page').click()
  await expect(pageNumber(page)).toHaveValue('43')
  await pageNumber(page).fill('1')
  await pageNumber(page).press('Enter')
  await expect(page.getByLabel('Previous page')).toBeDisabled()
  await page.getByLabel('Zoom in').click()
  await expect(page.getByLabel('Reset zoom')).toHaveText('125%')
  await page.getByLabel('Zoom out').click()
  await page.getByLabel('Expand reader').click()
  await expect(page.locator('.reader')).toHaveClass(/expanded/)
  await page.keyboard.press('Escape')
  await expect(page.locator('.reader')).not.toHaveClass(/expanded/)
  await page.locator('.hit').nth(1).click()
  await expect(pageNumber(page)).toHaveValue('74')
  await expect(page.locator('.highlight')).toBeVisible()
  await checkInk(page)
})

test('compares all rankings and opens a different match', async ({ page }) => {
  await ready(page)
  await page.getByRole('link', { name: 'Compare' }).click()
  const results = page.locator('.comparison .rows')
  await expect(results).toHaveCount(3)
  await expect(results.nth(0).locator('.page').first()).toHaveText('p. 44')
  await expect(results.nth(1).locator('.page').first()).toHaveText('p. 74')
  await results.nth(1).locator('.hit').first().click()
  await expect(pageNumber(page)).toHaveValue('74')
  await expect(page.getByLabel('Search method')).toHaveValue('keyword')
  await page.getByLabel('Search method').selectOption('hybrid')
  await expect(page.locator('.hit').first()).toContainText('RRF')
})

test('applies filters before ranking, including an impossible combination', async ({ page }) => {
  await ready(page)
  await page.getByLabel('Mission', { exact: true }).selectOption('11')
  await expect(page.locator('.hit').first()).toContainText('Apollo 11')
  await page.getByLabel('Year', { exact: true }).selectOption('1968')
  await expect(page.getByText('No matching documents')).toBeVisible()
  await page.getByLabel('Year', { exact: true }).selectOption('1969')
  await page.getByLabel('Document type').selectOption('press')
  await expect(page.locator('.hit').first()).toContainText('Apollo 11 Press Kit')
  await page.getByRole('button', { name: 'Reset filters' }).first().click()
  await expect(pageNumber(page)).toHaveValue('44')
  await page.getByLabel('Examples', { exact: true }).selectOption({ index: 3 })
  await expect(page.locator('.hit').first()).toContainText('Apollo 12')
})

test('encodes an unseen query and preserves a shareable URL', async ({ page }) => {
  await ready(page)
  await page.getByLabel('Clear search').click()
  await expect(page.getByLabel('Submit search')).toBeDisabled()
  const q = 'How did the Apollo 17 astronauts repair the rover fender?'
  await entry(page).fill(q)
  await entry(page).press('Enter')
  await expect(page.locator('.hit').first()).toContainText('Apollo 17 Mission Report', {
    timeout: 65000,
  })
  await expect(page.locator('.hit').first()).toContainText('Cosine')
  await expect(page.locator('.hit').first()).toContainText(/fender/i)
  await expect(page.locator('.highlight')).toBeVisible()
  expect(new URL(page.url()).searchParams.get('q')).toBe(q)
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('opens individual benchmark questions', async ({ page }) => {
  await page.goto('./#benchmarks')
  await expect(page.locator('button.caseRow')).toHaveCount(24)
  await page.locator('summary').click()
  await page.getByRole('checkbox').check()
  const count = await page.locator('button.caseRow').count()
  expect(count).toBeGreaterThan(0)
  expect(count).toBeLessThan(24)
  await page.locator('button.caseRow').first().click()
  await expect(page.locator('.comparison .rows')).toHaveCount(3)
  await expect(page.locator('.comparison .hit').first()).toBeVisible()
  await expect(page).toHaveURL(/#compare$/)
})

test('fits narrow phones and long questions', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await ready(page)
  await expect(page.locator('.highlight')).toBeInViewport()
  await entry(page).fill('lunar '.repeat(40))
  for (const width of [320, 390, 760, 900, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    )
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await page.locator('.hit').nth(1).click()
  await expect(pageNumber(page)).toHaveValue('74')
  await expect(page.locator('.highlight')).toBeInViewport()
})

test('has no serious accessibility violations on the three main views', async ({ page }) => {
  await ready(page)
  for (const view of ['Search', 'Compare', 'Benchmarks']) {
    await page.getByRole('link', { name: view, exact: true }).click()
    await expect(page.locator('main')).toBeVisible()
    const issues = (await new AxeBuilder({ page }).analyze()).violations
      .filter((v) => v.impact === 'critical' || v.impact === 'serious')
      .map((v) => [v.id, v.nodes[0]?.target, v.nodes[0]?.failureSummary])
    expect(issues).toEqual([])
  }
})

test('keeps the keyword index usable if model loading fails', async ({ page }) => {
  test.skip(!!process.env.TEST_API, 'The Docker service uses the local PyTorch model')
  await page.route('**/model_quantized.onnx', (route) => route.abort())
  await ready(page)
  await entry(page).fill('Which Apollo crew observed orange soil near a crater?')
  await entry(page).press('Enter')
  await expect(page.getByRole('alert')).toContainText('keyword')
  await expect(page.locator('.hit').first()).toContainText('BM25')
  await page.unroute('**/model_quantized.onnx')
  await page.getByRole('button', { name: 'Retry' }).click()
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(page.locator('.hit').first()).toBeVisible({ timeout: 65000 })
})
