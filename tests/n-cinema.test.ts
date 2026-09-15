import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, writeFile, chmod, rm, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import path from 'node:path'
import { Canvas, loadImage } from 'skia-canvas'
import { chromium } from 'playwright-core'
import { createStudioServer, type StudioServices } from '../src/cli/studio.js'
import { DEFAULTS } from '../src/cli/config.js'
import { cameraRect } from '../src/cli/cinema/frame.js'
import { localImageEngine } from '../src/cli/cinema/local.js'
import type { CinemaProject, CinemaJob, MediaAsset, ShotRequest } from '../src/cli/cinema/types.js'

const exec = promisify(execFile)
const offlineEngine = { status: async () => ({ image: false, imageModel: 'test', message: 'No local model configured.' }), generate: async () => { throw new Error('Should not run') } }
async function fixture(services: StudioServices = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), 'cinema-test-')), out = path.join(dir, 'out')
  const server = await createStudioServer({ ...DEFAULTS, out, audio: false, video: false }, { ...services, cinema: { engine: offlineEngine, ...services.cinema } })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  return { dir, out, url, post: (route: string, body: unknown) => fetch(url + '/api/cinema/' + route, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), close: async () => { server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve())); await rm(dir, { recursive: true, force: true }) } }
}
function project(image: MediaAsset): CinemaProject { return { version: 1, title: 'A local film', aspect: '16:9', look: 'natural', continuity: '', music: false, shots: [{ id: randomUUID(), title: 'Opening', prompt: '', duration: 4, motion: 'push', image }] } }
async function done(url: string, id: string): Promise<CinemaJob> {
  for (let i = 0; i < 1200; i++) { const job = await (await fetch(`${url}/api/cinema/job/${id}`)).json() as CinemaJob; if (job.state !== 'working') return job; await new Promise((r) => setTimeout(r, 50)) }
  throw new Error('Cinema job timed out')
}
test('Cinema: camera crops always cover the frame, including portrait and extreme source ratios', () => {
  for (const [iw, ih] of [[400, 300], [4000, 200], [200, 4000]]) for (const [w, h] of [[1280, 720], [720, 1280], [1280, 536]]) for (const motion of ['push', 'pull', 'pan-left', 'pan-right', 'still'] as const) for (let t = 0; t <= 1; t += .025) {
    const r = cameraRect(iw, ih, w, h, motion, t)
    assert.ok(r.x <= .001 && r.y <= .001 && r.x + r.w >= w - .001 && r.y + r.h >= h - .001)
  }
})

test('Cinema HTTP: validated local uploads, provenance, methods, origins, and missing generation setup', async () => {
  const f = await fixture()
  try {
    assert.match(await (await fetch(f.url + '/cinema')).text(), /movie magic/)
    assert.equal((await fetch(f.url + '/cinema.js')).status, 200)
    assert.match(await (await fetch(f.url + '/cinema/guide')).text(), /pretrained/)
    assert.equal((await fetch(f.url + '/api/cinema/sample')).status, 405)
    assert.equal((await fetch(f.url + '/api/cinema/meta', { method: 'POST' })).status, 405)
    assert.equal((await fetch(f.url + '/api/cinema/meta', { headers: { origin: 'https://example.com' } })).status, 403)
    assert.equal((await f.post('upload', { data: 'https://example.com/photo.png' })).status, 400)
    assert.equal((await f.post('upload', { data: 'data:image/png;base64,bm90YW5pbWFnZQ==' })).status, 400)
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><image href="https://example.com/private.png"/></svg>')
    assert.equal((await f.post('upload', { data: `data:image/png;base64,${svg.toString('base64')}` })).status, 400, 'reject vector content disguised as a raster upload')
    const c = new Canvas(300, 180); c.getContext('2d').fillStyle = 'orange'; c.getContext('2d').fillRect(0, 0, 300, 180)
    const uploaded = await f.post('upload', { data: `data:image/png;base64,${(await c.toBuffer('png')).toString('base64')}` }); assert.equal(uploaded.status, 201)
    const asset = await uploaded.json() as MediaAsset; assert.equal(asset.origin, 'upload')
    const bytes = Buffer.from(await (await fetch(f.url + asset.url)).arrayBuffer()); assert.equal((await loadImage(bytes)).width, 300)
    const p = project(asset)
    for (const invalid of [{ ...p, shots: [] }, { ...p, aspect: 'oops' }, { ...p, shots: [{ ...p.shots[0], duration: 999 }] }, { ...p, shots: [{ ...p.shots[0], image: { id: '../private' } }] }, { ...p, shots: [p.shots[0], p.shots[0]] }]) assert.equal((await f.post('export', { id: randomUUID(), project: invalid })).status, 400)
    const response = await f.post('generate', { id: randomUUID(), prompt: 'A waterfall', continuity: '', look: 'natural', aspect: '16:9', seed: 42 }); assert.equal(response.status, 503); assert.match((await response.json()).error, /No local model/)
    assert.ok(!(await readdir(path.join(f.out, 'builds'))).some((name) => name.endsWith('.building')))
  } finally { await f.close() }
})

test('Cinema jobs: immutable export snapshots, idempotency, exclusive admission, recovery, and failed job cleanup', { timeout: 25_000 }, async () => {
  let release!: () => void, started!: () => void, calls = 0, fail = false
  const gate = new Promise<void>((r) => { release = r }), began = new Promise<void>((r) => { started = r })
  const f = await fixture({ cinema: { render: async (p, _images, out) => { calls++; started(); await gate; if (fail) throw new Error('Deliberate encoder failure'); await writeFile(path.join(out, 'film.mp4'), 'video'); await writeFile(path.join(out, 'project.cinema.json'), JSON.stringify(p)) } } })
  try {
    const asset = await (await f.post('sample', {})).json() as MediaAsset, p = project(asset), id = randomUUID(), payload = { id, project: p }
    assert.equal((await f.post('export', payload)).status, 202); await began
    assert.equal((await f.post('export', payload)).status, 202)
    assert.equal((await f.post('export', { ...payload, project: { ...p, title: 'Different' } })).status, 409)
    assert.equal((await f.post('export', { id: randomUUID(), project: p })).status, 409)
    assert.equal((await fetch(f.url + `/out/builds/cinema-${id}.building/film.mp4`)).status, 404)
    p.title = 'Edited later'; release()
    const job = await done(f.url, id); assert.equal(job.state, 'ready'); assert.equal(calls, 1)
    const saved = await (await fetch(f.url + job.files![1].url)).json(); assert.equal(saved.title, 'A local film')
    const retry = await f.post('export', { id, project: { ...p, title: 'A local film' } }); assert.equal(retry.status, 202); assert.equal(calls, 1)
    fail = true; const failed = await (await f.post('export', { id: randomUUID(), project: p })).json(); assert.equal((await done(f.url, failed.id)).state, 'error')
    assert.ok(!(await readdir(path.join(f.out, 'builds'))).some((name) => name.endsWith('.building')))
    const stale = randomUUID(); await writeFile(path.join(f.out, '.cinema-jobs', `${stale}.json`), JSON.stringify({ hash: 'old', job: { id: stale, state: 'working', kind: 'image', message: '', started: 0 } }))
    const interrupted = await (await fetch(f.url + '/api/cinema/job/' + stale)).json(); assert.equal(interrupted.state, 'error'); assert.match(interrupted.error, /restarted/)
    fail = false; const next = await (await f.post('export', { id: randomUUID(), project: p })).json(); assert.equal((await done(f.url, next.id)).state, 'ready')
  } finally { release(); await f.close() }
})

test('Cinema local adapter: prompt stays inert, runtime is offline, and API credentials are not forwarded', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'cinema-adapter-'))
  try {
    const binary = path.join(dir, 'fake-mflux'), model = path.join(dir, 'model'), out = path.join(dir, 'output'); await mkdir(model); await mkdir(out)
    await writeFile(binary, `#!/usr/bin/env node\nconst fs=require('node:fs'); const args=process.argv.slice(2); const value=(k)=>args[args.indexOf(k)+1]; fs.writeFileSync(value('--output'), 'mock image'); fs.writeFileSync('observed.json',JSON.stringify({args,prompt:fs.readFileSync(value('--prompt-file'),'utf8'),offline:process.env.HF_HUB_OFFLINE,transformers:process.env.TRANSFORMERS_OFFLINE,keys:Object.keys(process.env).filter(k=>k.endsWith('API_KEY'))}));\n`)
    await chmod(binary, 0o755)
    const engine = localImageEngine({ binary, model }); assert.equal((await engine.status()).image, true)
    const request: ShotRequest = { prompt: 'A waterfall; $(touch should-never-exist) `echo nope`', look: 'natural', aspect: '9:16', seed: 42, continuity: 'Same golden light' }
    assert.equal((await engine.generate(request, out)).toString(), 'mock image')
    const observed = JSON.parse(await readFile(path.join(out, 'observed.json'), 'utf8'))
    assert.ok(observed.prompt.includes(request.prompt)); assert.equal(observed.offline, '1'); assert.equal(observed.transformers, '1'); assert.deepEqual(observed.keys, [])
    assert.ok(observed.args.includes('432')); assert.ok(observed.args.includes('768')); assert.ok(!observed.args.includes(request.prompt))
    assert.equal((await localImageEngine({ binary: 'relative', model }).status()).image, false)
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('Cinema generation jobs: generated bytes become local assets and failed inference permits retry', async () => {
  const c = new Canvas(256, 256); c.getContext('2d').fillStyle = '#b9d48e'; c.getContext('2d').fillRect(0, 0, 256, 256)
  const png = await c.toBuffer('png'); let fail = true, calls = 0
  const f = await fixture({ cinema: { engine: { status: async () => ({ image: true, imageModel: 'test local model', message: 'Ready' }), generate: async () => { calls++; if (fail) throw new Error('Inference failed'); return png } } } })
  try {
    const payload = { id: randomUUID(), prompt: 'A field at dawn', continuity: '', aspect: '16:9', look: 'natural', seed: 42 }
    const bad = await (await f.post('generate', payload)).json(); assert.equal((await done(f.url, bad.id)).state, 'error')
    fail = false; const good = await (await f.post('generate', { ...payload, id: randomUUID() })).json(), job = await done(f.url, good.id)
    assert.equal(job.state, 'ready'); assert.equal(job.asset!.origin, 'local-model'); assert.equal(job.asset!.prompt, payload.prompt)
    assert.equal((await fetch(f.url + job.asset!.url)).status, 200)
    assert.equal((await f.post('generate', { ...payload, id: good.id })).status, 202); assert.equal(calls, 2)
  } finally { await f.close() }
})

test('Cinema browser: offline demo, real moving frames, editing, responsive layout, reload, and actual portrait MP4 export', async (t) => {
  let browser
  try { browser = await chromium.launch({ channel: 'chrome', headless: true }) } catch { return t.skip('Chrome is required for Cinema browser integration') }
  const f = await fixture()
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } }), errors: string[] = [], remote: string[] = []
    page.on('pageerror', (e) => errors.push(e.message)); page.on('request', (r) => { if (r.url().startsWith('http') && !r.url().startsWith(f.url)) remote.push(r.url()) })
    await page.goto(f.url + '/cinema'); await page.waitForFunction(() => document.getElementById('status')?.textContent?.startsWith('Demo ready'))
    await page.waitForFunction(() => { const c = document.getElementById('frame') as HTMLCanvasElement; return c.getContext('2d')!.getImageData(640, 268, 1, 1).data[0] > 30 })
    assert.equal(await page.locator('.shot').count(), 3); assert.equal(await page.locator('#generate').isDisabled(), true)
    await page.screenshot({ path: '/tmp/explain-cinema-desktop.png', fullPage: true })
    const before = await page.locator('#frame').evaluate((c: HTMLCanvasElement) => c.toDataURL())
    await page.click('#play'); await page.waitForFunction(() => document.getElementById('clock')?.textContent?.startsWith('00:01')); await page.click('#play')
    const after = await page.locator('#frame').evaluate((c: HTMLCanvasElement) => c.toDataURL()); assert.notEqual(before, after)
    await page.locator('.shot').nth(1).click(); await page.fill('#shot-title', 'A closer look, edited'); await page.click('#move-left'); assert.equal(await page.locator('.shot-title').first().textContent(), 'A closer look, edited')
    await page.click('#remove'); await page.click('#remove'); await page.selectOption('#duration', '4'); await page.fill('#title', 'An offline portrait'); await page.click('[data-aspect="9:16"]'); await page.selectOption('#look', 'noir')
    await page.setViewportSize({ width: 390, height: 844 }); await page.screenshot({ path: '/tmp/explain-cinema-mobile.png', fullPage: true })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no horizontal overflow on mobile')
    await page.reload(); await page.waitForFunction(() => (document.getElementById('title') as HTMLInputElement).value === 'An offline portrait')
    assert.equal(await page.locator('.shot').count(), 1); assert.equal(await page.locator('#frame').getAttribute('width'), '720')
    await page.setInputFiles('#image-file', { name: 'a-real-photo.jpg', mimeType: 'image/jpeg', buffer: await readFile(new URL('../src/cli/cinema/sample.jpg', import.meta.url)) }); await page.waitForFunction(() => document.getElementById('status')?.textContent?.startsWith('Image imported'))
    await page.click('#export'); await page.waitForFunction(() => !document.getElementById('result')!.hidden, { timeout: 60_000 }); await page.waitForFunction(() => (document.getElementById('film') as HTMLVideoElement).readyState >= 1)
    const videoUrl = await page.locator('#film').getAttribute('src'), file = path.join(f.dir, 'film.mp4'); await writeFile(file, Buffer.from(await (await fetch(f.url + videoUrl)).arrayBuffer()))
    const info = JSON.parse((await exec('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file])).stdout)
    const video = info.streams.find((s: { codec_type: string }) => s.codec_type === 'video'), audio = info.streams.find((s: { codec_type: string }) => s.codec_type === 'audio')
    assert.equal(video.width, 720); assert.equal(video.height, 1280); assert.equal(video.codec_name, 'h264'); assert.equal(video.r_frame_rate, '24/1'); assert.equal(video.nb_frames, '96'); assert.equal(audio.codec_name, 'aac'); assert.ok(Math.abs(Number(info.format.duration) - 4) < .1)
    // An actual decoded output frame must contain image detail, not just valid empty video.
    const png = path.join(f.dir, 'frame.png'); await exec('ffmpeg', ['-v', 'error', '-i', file, '-frames:v', '1', png])
    const im = await loadImage(png), c = new Canvas(im.width, im.height), ctx = c.getContext('2d'); ctx.drawImage(im, 0, 0)
    const pixels = ctx.getImageData(0, 0, im.width, im.height).data; let bright = 0, chroma = 0, samples = 0
    for (let i = 0; i < pixels.length; i += 400) { if (pixels[i] > 50) bright++; chroma += Math.abs(pixels[i] - pixels[i + 1]) + Math.abs(pixels[i + 1] - pixels[i + 2]); samples++ }
    assert.ok(bright > 500); assert.ok(chroma / samples < 4, 'Noir treatment is present in the encoded video'); assert.deepEqual(remote, []); assert.deepEqual(errors, [])
  } finally { await browser.close(); await f.close() }
})
