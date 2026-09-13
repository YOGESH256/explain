import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile, mkdtemp, stat, readdir } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { createServer } from 'node:http'
import path from 'node:path'
import os from 'node:os'
import { chromium, type Browser } from 'playwright-core'
import { parseDocument } from '../src/core/dsl.js'
import { layoutAll } from '../src/core/layout.js'
import { skiaMeasurer } from '../src/core/measure-node.js'
import { renderWeb, extractParams, applyParams } from '../src/targets/web.js'

const PAGE_LIMIT = 1024 * 1024

async function buildPage(file: string, dir: string, explorable = false) {
  const src = await readFile(file, 'utf8')
  const doc = parseDocument(applyParams(src, Object.fromEntries(extractParams(src).map((p) => [p.name, p.value]))))
  const scenes = layoutAll(doc.scenes, skiaMeasurer, doc.meta)
  const out = path.join(dir, 'index.html')
  await renderWeb(scenes, out, path.basename(file, '.explain'), explorable ? { source: src } : {})
  return { out, scenes }
}

/** Chrome without a browser download: the stable channel, else Puppeteer's cached Chrome, else skip. */
async function launch(): Promise<Browser | null> {
  try { return await chromium.launch({ channel: 'chrome', headless: true }) } catch {}
  const cache = path.join(os.homedir(), '.cache/puppeteer/chrome')
  if (existsSync(cache)) {
    for (const v of (await readdir(cache)).sort().reverse()) {
      const exe = path.join(cache, v, 'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing')
      if (existsSync(exe)) { try { return await chromium.launch({ executablePath: exe, headless: true }) } catch {} }
    }
  }
  return null
}

test('params: extract both syntaxes, substitute tokens, drop param lines', () => {
  const src = '#param n = 3 [2..6]\nparam: k = 0.5 [0..1] step 0.25\ntitle: {n} and {k} and {x}\n'
  const ps = extractParams(src)
  assert.deepEqual(ps, [{ name: 'n', value: 3, min: 2, max: 6, step: 1 }, { name: 'k', value: 0.5, min: 0, max: 1, step: 0.25 }])
  assert.equal(applyParams(src, { n: 4, k: 0.75 }), 'title: 4 and 0.75 and {x}\n')
})

test('web: single index.html under 1 MB without audio, has the player and no explorable panel by default', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'explain-web-'))
  const { out } = await buildPage('examples/how-dns-works.explain', dir)
  const size = (await stat(out)).size
  assert.ok(size < PAGE_LIMIT, `index.html is ${size} bytes`)
  const html = await readFile(out, 'utf8')
  assert.match(html, /const SCENES=\[/); assert.match(html, /const SOURCE=null/); assert.match(html, /id="cap"/)
})

const skipMsg = 'no Chrome found (stable channel or ~/.cache/puppeteer)'
test('player: plays 3 s from file://, the canvas is non-blank and the clock advanced', async (t) => {
  const browser = await launch(); if (!browser) return t.skip(skipMsg)
  try {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'explain-web-'))
    const { out, scenes } = await buildPage('examples/how-dns-works.explain', dir)
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
    const errors: string[] = []; page.on('pageerror', (e) => errors.push(e.message))
    await page.goto('file://' + out)
    await page.click('#play')
    await page.waitForTimeout(3000)
    const r = await page.evaluate(() => {
      const ex = (window as any).explain, c = document.getElementById('c') as HTMLCanvasElement
      const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data
      const bg = [d[0], d[1], d[2]]
      let diff = 0
      for (let i = 0; i < d.length; i += 4 * 97) if (Math.abs(d[i] - bg[0]) + Math.abs(d[i + 1] - bg[1]) + Math.abs(d[i + 2] - bg[2]) > 30) diff++
      return { time: ex.time as number, playing: ex.playing as boolean, diff, samples: d.length / (4 * 97), w: c.width, h: c.height, clock: document.getElementById('clock')!.textContent, thumbs: document.querySelectorAll('#scenes canvas').length }
    })
    assert.deepEqual(errors, [])
    assert.ok(r.time >= 2.5 && r.time <= 4, `clock advanced to ${r.time}`)
    assert.ok(r.playing)
    assert.equal(r.w, scenes[0].size?.w ?? 1920); assert.equal(r.h, scenes[0].size?.h ?? 1080)
    assert.ok(r.diff / r.samples > 0.005, `canvas is blank: ${r.diff}/${r.samples} samples differ from the background`)
    assert.match(r.clock!, /^0:0[2-4] \/ /)
    assert.equal(r.thumbs, scenes.length)
    // captions overlay shows the current cue once enabled
    await page.keyboard.press('c')
    const capShown = await page.evaluate(() => !document.getElementById('cap')!.hidden && document.getElementById('cap')!.textContent!.length > 0)
    assert.ok(capShown, 'captions overlay visible with text')
    // mobile: controls still fit at phone width, no horizontal overflow
    await page.setViewportSize({ width: 390, height: 780 })
    await page.waitForTimeout(200)
    const m = await page.evaluate(() => ({ scrollW: document.documentElement.scrollWidth, innerW: innerWidth, playH: document.getElementById('play')!.getBoundingClientRect().height, canvasW: document.getElementById('c')!.getBoundingClientRect().width }))
    assert.ok(m.scrollW <= m.innerW + 1, `page scrolls horizontally: ${m.scrollW} > ${m.innerW}`)
    assert.ok(m.playH >= 44, `touch target ${m.playH}px`)
    assert.ok(m.canvasW <= m.innerW)
  } finally { await browser.close() }
})

test('player: served over http, sliders re-solve the layout in the page with zero violations', async (t) => {
  const browser = await launch(); if (!browser) return t.skip(skipMsg)
  const dir = await mkdtemp(path.join(os.tmpdir(), 'explain-web-'))
  const { out } = await buildPage('tests/d-explorable.explain', dir, true)
  assert.ok((await stat(out)).size < PAGE_LIMIT)
  const html = await readFile(out)
  const server = createServer((_, res) => { res.setHeader('content-type', 'text/html'); res.end(html) }).listen(0)
  const port = (server.address() as { port: number }).port
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
    const errors: string[] = []; page.on('pageerror', (e) => errors.push(e.message))
    await page.goto(`http://127.0.0.1:${port}/`)
    const before = await page.evaluate(() => {
      const ex = (window as any).explain
      return { sliders: document.querySelectorAll('#params input[type=range]').length, title: ex.scenes[0].elems.find((e: any) => e.type === 'text').lines.join(' '), items: ex.scenes[1].elems.filter((e: any) => e.type === 'text').length }
    })
    assert.equal(before.sliders, 2)
    assert.equal(before.title, 'A lookup in 3 hops')
    const slider = page.locator('#params input[name="hops"]')
    await slider.focus()
    await slider.press('ArrowRight'); await slider.press('ArrowRight')
    await page.waitForTimeout(300)
    const after = await page.evaluate(() => {
      const ex = (window as any).explain
      return { title: ex.scenes[0].elems.find((e: any) => e.type === 'text').lines.join(' '), solve: ex.lastSolve, params: ex.params, sub: ex.scenes[0].elems.filter((e: any) => e.type === 'text')[1].lines.join(' ') }
    })
    assert.deepEqual(errors, [])
    assert.equal(after.params.hops, 5)
    assert.equal(after.title, 'A lookup in 5 hops')
    assert.deepEqual(after.solve, { violations: 0 })
    const viaApi = await page.evaluate(() => { const ex = (window as any).explain; ex.setParam('ttl', 3600); return { ok: ex.lastSolve, sub: ex.scenes[0].elems.filter((e: any) => e.type === 'text')[1].lines.join(' ') } })
    assert.equal(viaApi.sub, 'cached for 3600 seconds'); assert.deepEqual(viaApi.ok, { violations: 0 })
  } finally { server.close(); await browser.close() }
})
