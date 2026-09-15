import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, readFile, readdir, symlink, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { request, type Server } from 'node:http'
import { Canvas, loadImage } from 'skia-canvas'
import { createStudioServer, type StudioServices } from '../src/cli/studio.js'
import { DEFAULTS } from '../src/cli/config.js'
import { compile } from '../src/cli/compile.js'
import type { StudioJob, PreviewResult } from '../src/cli/studio/types.js'

async function fixture(services: StudioServices = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), 'explain-studio-')), out = path.join(dir, 'out')
  const server = await createStudioServer({ ...DEFAULTS, out, audio: false, video: false }, services)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  return { dir, out, server, url, post: (route: string, body: unknown) => fetch(url + route, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), close: async () => { await close(server); await rm(dir, { recursive: true, force: true }) } }
}
async function close(server: Server) { server.closeAllConnections(); await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())) }
function deferred() { let release!: () => void; const promise = new Promise<void>((resolve) => { release = resolve }); return { promise, release } }
async function done(url: string, id: string): Promise<StudioJob> {
  for (let i = 0; i < 400; i++) { const job = await (await fetch(`${url}/api/job/${id}`)).json() as StudioJob; if (job.done) return job; await new Promise((resolve) => setTimeout(resolve, 25)) }
  throw new Error('Studio job did not finish')
}

test('Studio: validates actual HTTP requests, blocks foreign origins, and serves bundled UI assets', async () => {
  const f = await fixture()
  try {
    const page = await fetch(f.url); assert.equal(page.status, 200); assert.match(await page.text(), /Your story, in words/)
    const meta = await (await fetch(f.url + '/api/meta')).json(); assert.ok(meta.examples.includes('how-dns-works.explain')); assert.ok(meta.accents.some((a: { name: string }) => a.name === 'lime'))
    assert.match(await (await fetch(f.url + '/studio.css')).text(), /@font-face/)
    assert.equal((await fetch(f.url + '/studio.js')).status, 200)
    for (const body of [null, [], {}, { source: 3 }, { source: '  ' }]) assert.equal((await f.post('/api/preview', body)).status, 400)
    assert.equal((await fetch(f.url + '/api/preview')).status, 405)
    assert.equal((await fetch(f.url + '/api/preview', { method: 'POST', body: '{}' })).status, 415)
    assert.equal((await fetch(f.url + '/api/preview', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{' })).status, 400)
    assert.equal((await f.post('/api/preview', { source: 'अ'.repeat(700_000) })).status, 413, 'limit counts bytes, not characters')
    assert.equal((await fetch(f.url + '/api/meta', { headers: { origin: 'https://example.com' } })).status, 403)
    const foreignHost = await new Promise<number | undefined>((resolve, reject) => {
      const req = request(f.url, { headers: { host: 'example.com' } }, (res) => { res.resume(); resolve(res.statusCode) }); req.on('error', reject); req.end()
    })
    assert.equal(foreignHost, 403)
    assert.equal((await f.post('/api/build', { source: 'title: A', audio: 'false' })).status, 400)
    assert.equal((await f.post('/api/gen', { topic: 'A', seconds: '60' })).status, 400)
    assert.equal((await f.post('/api/gen', { topic: 'A', seconds: 900 })).status, 400)
    const bad = await (await f.post('/api/preview', { source: 'nope: Hello' })).json(); assert.match(bad.error, /script.explain:1/); assert.doesNotMatch(bad.error, /studio-[a-f0-9]/)
    assert.deepEqual(await readdir(f.out), [], 'temporary source snapshots are removed')
  } finally { await f.close() }
})

test('Studio: simultaneous previews keep independent sources and bound concurrency', async () => {
  const gate = deferred(), bothStarted = deferred(); let count = 0
  const sources: string[] = []
  const f = await fixture({ compile: async (file, fps) => { if (++count === 2) bothStarted.release(); await gate.promise; sources.push(await readFile(file, 'utf8')); return compile(file, fps) } })
  try {
    const a = f.post('/api/preview', { source: 'title: First story' }), b = f.post('/api/preview', { source: 'aspect: 9:16\ntitle: Second story' })
    await bothStarted.promise
    assert.equal((await f.post('/api/preview', { source: 'title: Third' })).status, 429)
    gate.release()
    const [ra, rb] = await Promise.all([a.then((r) => r.json()), b.then((r) => r.json())]) as PreviewResult[]
    assert.equal(ra.scenes[0].title, 'First story'); assert.equal(rb.scenes[0].title, 'Second story')
    assert.equal(rb.layout[0].size?.w, 1080); assert.equal(rb.layout[0].size?.h, 1920)
    assert.ok(ra.slides[0].startsWith('data:image/jpeg;base64,')); assert.ok(ra.frames > 0)
    const image = await loadImage(ra.slides[0]), thumbnail = new Canvas(image.width, image.height), ctx = thumbnail.getContext('2d')
    ctx.drawImage(image, 0, 0)
    const pixels = ctx.getImageData(0, 0, image.width, image.height).data
    let bright = 0; for (let i = 0; i < pixels.length; i += 4) if (pixels[i] > 160 && pixels[i + 1] > 160 && pixels[i + 2] > 160) bright++
    assert.ok(bright > 100, 'thumbnail must contain the headline, not just a cropped blank corner')
    assert.equal(new Set(sources).size, 2)
  } finally { gate.release(); await f.close() }
})

test('Studio: build admission is exclusive, source stays immutable, and failure releases the slot', async () => {
  const gate = deferred(), started = deferred(); const reads: string[] = []; let fail = false
  const f = await fixture({ build: async (file, cfg) => {
    reads.push(await readFile(file, 'utf8')); started.release(); await gate.promise; reads.push(await readFile(file, 'utf8'))
    if (fail) throw new Error('Test export failure')
    await mkdir(cfg.out, { recursive: true }); await writeFile(path.join(cfg.out, 'slides.pdf'), 'PDF'); return 0
  } })
  try {
    const responses = await Promise.all([f.post('/api/build', { source: 'title: Original' }), f.post('/api/build', { source: 'title: Original' })])
    assert.deepEqual(responses.map((r) => r.status).sort(), [202, 409])
    const { id } = await responses.find((r) => r.status === 202)!.json(); await started.promise
    await f.post('/api/preview', { source: 'title: Edited during export' }); gate.release()
    const job = await done(f.url, id); assert.equal(job.ok, true); assert.deepEqual(reads, ['title: Original', 'title: Original'])
    assert.deepEqual(job.files, ['slides.pdf', 'source.explain'])
    assert.equal(await (await fetch(f.url + job.out + '/source.explain')).text(), 'title: Original')
    fail = true
    const failed = await (await f.post('/api/build', { source: 'title: Failure' })).json(); const bad = await done(f.url, failed.id)
    assert.equal(bad.ok, false); assert.match(bad.error!, /Test export failure/)
    fail = false
    const retry = await (await f.post('/api/build', { source: 'title: Retry' })).json(); assert.equal((await done(f.url, retry.id)).ok, true)
    assert.ok(!(await readdir(f.out)).some((file) => file.startsWith('.studio-')))
  } finally { gate.release(); await f.close() }
})

test('Studio: video byte ranges, HEAD, missing files, and symlink containment over HTTP', async () => {
  const f = await fixture()
  try {
    const dir = path.join(f.out, 'builds', 'example'); await mkdir(dir, { recursive: true })
    await writeFile(path.join(dir, 'video.mp4'), '0123456789'); await writeFile(path.join(f.dir, 'secret.explain'), 'private')
    await symlink(path.join(f.dir, 'secret.explain'), path.join(dir, 'secret.explain'))
    await mkdir(path.join(f.out, 'builds', 'unfinished.building')); await writeFile(path.join(f.out, 'builds', 'unfinished.building', 'layout.json'), '{}')
    const url = f.url + '/out/builds/example/video.mp4'
    for (const [range, body, contentRange] of [['bytes=2-5', '2345', 'bytes 2-5/10'], ['bytes=7-', '789', 'bytes 7-9/10'], ['bytes=-3', '789', 'bytes 7-9/10'], ['bytes=7-200', '789', 'bytes 7-9/10']]) {
      const response = await fetch(url, { headers: { range } }); assert.equal(response.status, 206); assert.equal(response.headers.get('content-range'), contentRange); assert.equal(await response.text(), body)
    }
    for (const range of ['bytes=10-', 'bytes=5-2', 'bytes=-0', 'bytes=-', 'bytes=0-1,3-4', 'bytes=potato']) { const r = await fetch(url, { headers: { range } }); assert.equal(r.status, 416, range); assert.equal(r.headers.get('content-range'), 'bytes */10') }
    const head = await fetch(url, { method: 'HEAD' }); assert.equal(head.status, 200); assert.equal(head.headers.get('content-length'), '10'); assert.equal(await head.text(), '')
    assert.equal((await fetch(f.url + '/out/builds/example/secret.explain')).status, 404)
    assert.equal((await fetch(f.url + '/out/builds/example/missing.mp4')).status, 404)
    assert.equal((await fetch(f.url + '/out/builds/%ZZ')).status, 400)
    assert.equal((await fetch(f.url + '/out/current.explain')).status, 404)
    assert.equal((await fetch(f.url + '/out/builds/unfinished.building/layout.json')).status, 404)
  } finally { await f.close() }
})

test('Studio: examples resolve independently of cwd and cannot escape through symlinks', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'studio-examples-')), examples = path.join(dir, 'examples')
  await mkdir(examples); await writeFile(path.join(examples, 'valid.explain'), 'image: "image with spaces.png"\n'); await writeFile(path.join(dir, 'secret.explain'), 'private'); await symlink(path.join(dir, 'secret.explain'), path.join(examples, 'escape.explain'))
  const f = await fixture({ examplesDir: examples })
  try {
    const good = await (await fetch(f.url + '/api/example?name=valid.explain')).json(); assert.ok(good.text.includes(path.join(examples, 'image with spaces.png')))
    assert.equal((await fetch(f.url + '/api/example?name=escape.explain')).status, 404)
    assert.equal((await fetch(f.url + '/api/example?name=../secret.explain')).status, 404)
  } finally { await f.close(); await rm(dir, { recursive: true, force: true }) }
  const missing = await fixture({ examplesDir: path.join(dir, 'missing') })
  try { assert.deepEqual((await (await fetch(missing.url + '/api/meta')).json()).examples, []) } finally { await missing.close() }
})
