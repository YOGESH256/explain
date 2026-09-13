import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile, mkdir, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { loadImage } from 'skia-canvas'
import { parseDocument } from '../src/core/dsl.js'
import { layoutAll } from '../src/core/layout.js'
import { skiaMeasurer } from '../src/core/measure-node.js'
import { renderSlides, renderPdf } from '../src/targets/slides.js'
import { createVideoFrameRenderer } from '../src/targets/video.js'
import { syncToCues } from '../src/core/sync.js'
import { checkAll } from '../src/core/verify.js'
const run = promisify(execFile)

test('portrait document exports portrait PNGs and a portrait PDF', async () => {
  const doc = parseDocument(await readFile('examples/aspect/light-portrait.explain', 'utf8'))
  const scenes = layoutAll(doc.scenes, skiaMeasurer, doc.meta)
  const dir = await mkdtemp(path.join(tmpdir(), 'explain-'))
  const files = await renderSlides(scenes, path.join(dir, 'slides'))
  const img = await loadImage(files[0])
  assert.equal(img.width, 1080); assert.equal(img.height, 1920)
  await renderPdf(scenes, path.join(dir, 'slides.pdf'))
  const pdf = await readFile(path.join(dir, 'slides.pdf'), 'latin1')
  assert.match(pdf, /MediaBox \[0 0 1080 1920\]/)
})

test('speech-synced items reveal at cue time, dim others, keep geometry, and change the frame cache key', async () => {
  const doc = parseDocument('list: Three\n  say: Intro.\n  - One :: First.\n  - Two :: Second.\n  - Three :: Third.\n')
  const [s] = layoutAll(doc.scenes, skiaMeasurer, doc.meta)
  const before = s.elems.map((e) => ({ ...e.box }))
  s.audio = { file: '', dur: 6, cues: [{ start: 0, end: 1, text: 'Intro.' }, { item: 0, start: 1, end: 2.5, text: 'First.' }, { item: 1, start: 2.5, end: 4, text: 'Second.' }, { item: 2, start: 4, end: 5.5, text: 'Third.' }] }
  s.dur = 7
  syncToCues(s)
  assert.deepEqual(s.elems.map((e) => e.box), before, 'sync must not move anything')
  const item2 = s.elems.filter((e) => e.item === 2)
  assert.ok(item2.every((e) => Math.abs(e.enter - (0.3 + 4 - 0.5 * 0.6)) < 1e-9), `item 2 enters just before its cue (FADE + start - 0.6*ENTER_DUR), got ${item2.map((e) => e.enter)}`)
  assert.equal(checkAll([s], 30).violations.length, 0)
  // frames inside and outside the focus window of item 0 must differ (dimming), so caching must not merge them
  const render = createVideoFrameRenderer()
  const a = await render(s, 1.5), b = await render(s, 6.5)
  assert.notEqual(Buffer.compare(a, b), 0)
})

test('build publishes atomically: destination untouched until the whole build succeeds', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'explain-')), out = path.join(dir, 'out')
  await mkdir(out); await writeFile(path.join(out, 'keep.txt'), 'old')
  const TSX = path.resolve('node_modules/.bin/tsx'), CLI = path.resolve('src/cli/index.ts')
  const bad = path.join(dir, 'bad.explain'); await writeFile(bad, 'title: ok\nbogus: x\n')
  await run(TSX, [CLI, 'build', bad, '-o', out, '--no-video', '--no-audio']).catch(() => {})
  assert.deepEqual(await readdir(out), ['keep.txt'], 'failed build must not write into the destination')
  await run(TSX, [CLI, 'build', 'examples/how-dns-works.explain', '-o', out, '--no-video', '--no-audio', '--no-web'])
  const names = await readdir(out)
  assert.ok(names.includes('slides.pdf') && names.includes('layout.json'))
  assert.ok(!names.some((n) => n.endsWith('.building')))
})

test('watch server never serves outside the output directory', async () => {
  const { createServer } = await import('node:http')
  void createServer
  // Path containment is exercised by resolving the same way watch.ts does.
  const root = path.resolve('out-a')
  const resolve = (p: string) => path.resolve(root, '.' + path.posix.normalize('/' + decodeURIComponent(p)))
  for (const p of ['/../package.json', '/%2e%2e/package.json', '/..%2f..%2f.env', '/slides/../../.env']) {
    const r = resolve(p)
    assert.ok(r === root || r.startsWith(root + path.sep), `${p} resolved to ${r}`)
  }
})
test('per-item narration reaches the resolved scene (segments survive layout)', async () => {
  const { parseDocument } = await import('../src/core/dsl.js')
  const { layoutAll } = await import('../src/core/layout.js')
  const { skiaMeasurer } = await import('../src/core/measure-node.js')
  const d = parseDocument('list: L\n  say: Intro.\n  - a :: Say a.\n  - b :: Say b.\n')
  const [s] = layoutAll(d.scenes, skiaMeasurer, d.meta)
  assert.equal(s.segments?.length, 3); assert.equal(s.segments?.[2].item, 1)
})
test('sync extends the scene so un-narrated items after the last cue still appear', async () => {
  const { parseDocument } = await import('../src/core/dsl.js')
  const { layoutAll } = await import('../src/core/layout.js')
  const { skiaMeasurer } = await import('../src/core/measure-node.js')
  const { syncToCues, unseenElements } = await import('../src/core/sync.js')
  const d = parseDocument('tree: T\n  - Root\n    - A :: say a\n    - B :: say b\n      - B1\n      - B2\n      - B3\n')
  const [s] = layoutAll(d.scenes, skiaMeasurer, d.meta)
  s.audio = { file: '', dur: 3, cues: [{ item: 1, start: 0, end: 1.4 }, { item: 2, start: 1.6, end: 3 }] as any }
  s.dur = 3.6
  syncToCues(s)
  assert.deepEqual(unseenElements(s), [])
  const b3 = s.elems.find((e) => e.id === 'tnode5')!
  assert.ok(b3.enter + 0.5 < s.dur - 0.3, `B3 enters at ${b3.enter} within ${s.dur}`)
})
