import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { chromium, type Page } from 'playwright-core'
import { createStudioServer } from '../src/cli/studio.js'
import { DEFAULTS } from '../src/cli/config.js'

async function verified(page: Page) { await page.waitForFunction(() => document.getElementById('verified')?.textContent === 'Layout verified', { timeout: 20_000 }) }
async function fixture() {
  const dir = await mkdtemp(path.join(tmpdir(), 'studio-browser-'))
  const server = await createStudioServer({ ...DEFAULTS, out: path.join(dir, 'out'), audio: false, video: false })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return { dir, url: `http://127.0.0.1:${(server.address() as { port: number }).port}`, close: async () => { server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve())); await rm(dir, { recursive: true, force: true }) } }
}

test('Studio browser: real motion, responsive canvas, design, recovery, import, and export', async (t) => {
  let browser
  try { browser = await chromium.launch({ channel: 'chrome', headless: true }) } catch { return t.skip('Chrome is required for Studio browser integration') }
  const f = await fixture()
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 960 } }), errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.goto(f.url); await verified(page)
    assert.equal(await page.locator('.scene-card').count(), 4)
    const initial = await page.locator('#src').inputValue()
    assert.ok((await page.locator('#status').textContent())?.includes('0 overlaps'))
    await page.screenshot({ path: '/tmp/explain-studio-desktop.png', fullPage: true })
    await page.click('#play'); await page.waitForFunction(() => document.getElementById('clock')?.textContent?.startsWith('00:01'))
    await page.click('#play')
    const nonBlank = await page.evaluate(() => {
      const c = document.getElementById('canvas') as HTMLCanvasElement, d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data
      let count = 0; for (let i = 0; i < d.length; i += 4 * 193) if (d[i] + d[i + 1] + d[i + 2] > 200) count++
      return count
    })
    assert.ok(nonBlank > 30, 'preview contains visible content')
    await page.locator('.scene-card').nth(2).click(); assert.equal(await page.locator('.scene-card').nth(2).getAttribute('aria-pressed'), 'true')
    await page.click('#tab-design'); await page.selectOption('#aspect', '9:16'); await verified(page)
    assert.equal(await page.locator('#canvas').getAttribute('width'), '1080'); assert.equal(await page.locator('#canvas').getAttribute('height'), '1920')
    await page.click('[aria-label="Coral accent"]'); await verified(page)
    assert.match(await page.locator('#src').inputValue(), /accent: coral/)
    await page.selectOption('#aspect', ''); await verified(page)
    await page.click('#tab-script')
    await page.fill('#src', initial); await verified(page)
    await page.setViewportSize({ width: 390, height: 844 }); await page.screenshot({ path: '/tmp/explain-studio-mobile.png', fullPage: true })
    const mobile = await page.evaluate(() => ({ w: innerWidth, scroll: document.documentElement.scrollWidth, canvas: document.getElementById('canvas')!.getBoundingClientRect().width }))
    assert.ok(mobile.scroll <= mobile.w, `mobile overflow: ${mobile.scroll}/${mobile.w}`); assert.ok(mobile.canvas <= mobile.w)
    await page.setViewportSize({ width: 1440, height: 960 })
    await page.fill('#src', 'title: Draft safely saved\n'); await verified(page); await page.waitForTimeout(350); await page.reload(); await verified(page)
    assert.equal(await page.locator('#src').inputValue(), 'title: Draft safely saved\n')
    await page.click('#templates'); await page.fill('#template-search', 'how dns'); await page.getByRole('button', { name: /How dns works/i }).click(); await page.locator('#templates-dialog').waitFor({ state: 'hidden' }); await verified(page)
    assert.notEqual(await page.locator('#src').inputValue(), 'title: Draft safely saved\n')
    await page.click('#help'); await page.click('#restore'); await verified(page)
    assert.equal(await page.locator('#src').inputValue(), 'title: Draft safely saved\n')
    await page.setInputFiles('#file-input', { name: 'imported.explain', mimeType: 'text/plain', buffer: Buffer.from('title: Imported story\n  dur: 1\n') }); await page.waitForFunction(() => document.getElementById('project-name')?.textContent === 'Imported'); await verified(page)
    assert.equal(await page.locator('#project-name').textContent(), 'Imported')
    const downloadEvent = page.waitForEvent('download'); await page.click('#download'); const download = await downloadEvent
    assert.equal(download.suggestedFilename(), 'imported.explain'); assert.match(await readFile((await download.path())!, 'utf8'), /Imported story/)
    // Real compile failure must release the form; retry then builds real PDF/PPTX/web artifacts.
    await page.fill('#src', 'nope: broken'); await page.waitForFunction(() => !document.getElementById('diagnostics')!.hidden)
    await page.click('#export'); await page.selectOption('#export-kind', 'slides'); await page.selectOption('#audio', 'no'); await page.click('#build')
    await page.waitForFunction(() => document.getElementById('build-state')?.textContent === 'Export needs attention')
    assert.equal(await page.locator('#build').isEnabled(), true)
    await page.locator('#export-dialog [data-close]').click()
    await page.fill('#src', 'title: Export this story\n  dur: 1\n'); await verified(page)
    await page.click('#export'); await page.click('#build')
    await page.waitForFunction(() => document.getElementById('build-state')?.textContent === 'Your story is ready.', { timeout: 30_000 })
    assert.ok(await page.locator('#download-links a').count() >= 6)
    assert.equal(await page.locator('#video').isVisible(), false)
    const sourceLink = await page.getByRole('link', { name: 'Source script' }).getAttribute('href')
    assert.equal(await (await fetch(f.url + sourceLink)).text(), 'title: Export this story\n  dur: 1\n')
    const pdfLink = await page.getByRole('link', { name: 'Slides · PDF' }).getAttribute('href')
    assert.equal((await fetch(f.url + pdfLink)).status, 200)
    await page.selectOption('#export-kind', 'video'); await page.click('#build')
    await page.waitForFunction(() => document.getElementById('build-state')?.textContent === 'Your story is ready.', { timeout: 30_000 })
    assert.equal(await page.locator('#video').isVisible(), true)
    await page.waitForFunction(() => (document.getElementById('video') as HTMLVideoElement).readyState >= 1)
    assert.ok(await page.locator('#video').evaluate((v: HTMLVideoElement) => v.duration > 0))
    assert.deepEqual(errors, [])
  } finally { await browser.close(); await f.close() }
})

test('Studio browser: AI draft is applied explicitly and expired export sessions allow a new build', async (t) => {
  let browser
  try { browser = await chromium.launch({ channel: 'chrome', headless: true }) } catch { return t.skip('Chrome is required for Studio browser integration') }
  const f = await fixture()
  try {
    const page = await browser.newPage()
    await page.addInitScript(() => localStorage.setItem('explain.studio.job.v1', 'expired-session'))
    await page.route('**/api/meta', async (route) => { const response = await route.fetch(); await route.fulfill({ json: { ...await response.json(), hasKey: true } }) })
    let release!: () => void, started!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve }), requestStarted = new Promise<void>((resolve) => { started = resolve })
    await page.route('**/api/gen', async (route) => { started(); await gate; await route.fulfill({ json: { source: 'title: A generated idea\n' } }) })
    await page.goto(f.url); await verified(page)
    await page.waitForFunction(() => document.getElementById('build-state')?.textContent === 'Start a new export')
    assert.equal(await page.locator('#build').isEnabled(), true)
    await page.click('#open-gen'); await page.fill('#topic', 'A useful explanation'); await page.click('#generate-submit'); await requestStarted
    await page.locator('#generate-dialog [data-close]').click(); await page.fill('#src', 'title: Keep these new edits\n'); release(); await verified(page)
    await page.waitForFunction(() => !document.getElementById('generated-result')!.hidden)
    assert.equal(await page.locator('#generated-source').textContent(), 'title: A generated idea\n')
    assert.equal(await page.locator('#src').inputValue(), 'title: Keep these new edits\n')
    await page.click('#open-gen'); await page.click('#use-generated'); await verified(page)
    assert.equal(await page.locator('#src').inputValue(), 'title: A generated idea\n')
    await page.click('#help'); await page.click('#restore'); await verified(page)
    assert.equal(await page.locator('#src').inputValue(), 'title: Keep these new edits\n')
  } finally { await browser.close(); await f.close() }
})

test('Studio browser: stale previews are ignored and failed requests can be retried', async (t) => {
  let browser
  try { browser = await chromium.launch({ channel: 'chrome', headless: true }) } catch { return t.skip('Chrome is required for Studio browser integration') }
  const f = await fixture()
  try {
    const page = await browser.newPage(), errors: string[] = []; page.on('pageerror', (e) => errors.push(e.message))
    await page.goto(f.url); await verified(page)
    let release!: () => void, started!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve }), requestStarted = new Promise<void>((resolve) => { started = resolve })
    await page.route('**/api/preview', async (route) => {
      if (route.request().postDataJSON().source.includes('Old delayed story')) { started(); await gate }
      await route.continue()
    })
    await page.fill('#src', 'title: Old delayed story'); await requestStarted
    await page.fill('#src', 'title: Latest story'); release(); await verified(page)
    assert.match(await page.locator('.scene-card').first().getAttribute('aria-label') ?? '', /Latest story/)
    await page.unroute('**/api/preview')
    await page.route('**/api/preview', (route) => route.abort(), { times: 1 })
    await page.fill('#src', 'title: Network recovery'); await page.waitForFunction(() => document.getElementById('verified')?.textContent === 'Preview out of date')
    await page.click('#retry'); await verified(page)
    assert.match(await page.locator('.scene-card').first().getAttribute('aria-label') ?? '', /Network recovery/)
    // Script-provided text stays inert in the UI.
    await page.fill('#src', 'title: <img src=x onerror=alert(1)>'); await verified(page)
    assert.equal(await page.locator('.scene-card-label img').count(), 0)
    assert.deepEqual(errors, [])
  } finally { await browser.close(); await f.close() }
})
