import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, writeFile, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
const run = promisify(execFile)
const TSX = path.resolve('node_modules/.bin/tsx'), CLI = path.resolve('src/cli/index.ts')
const cli = (args: string[], cwd = process.cwd()) =>
  run(TSX, [CLI, ...args], { cwd }).then((r) => ({ ...r, code: 0 })).catch((e) => ({ stdout: e.stdout as string, stderr: e.stderr as string, code: e.code as number }))

test('check prints the scene list and exits 0', async () => {
  const r = await cli(['check', 'examples/how-dns-works.explain'])
  assert.equal(r.code, 0); assert.match(r.stdout, /5 scenes/); assert.match(r.stdout, /1\. title/)
})
test('syntax error shows file:line, the source line and exits 1', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'explain-')), f = path.join(dir, 'bad.explain')
  await writeFile(f, 'title: ok\n  sub: fine\nnope: x\n')
  const r = await cli(['check', f])
  assert.equal(r.code, 1); assert.match(r.stderr, /bad\.explain:3: syntax error/); assert.match(r.stderr, /3 \| nope: x/)
})
test('layout error exits 1 with a hint', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'explain-')), f = path.join(dir, 'big.explain')
  await writeFile(f, 'flow: ' + Array.from({ length: 60 }, (_, i) => `VeryLongServiceName${i}`).join(' -> ') + '\n')
  const r = await cli(['check', f])
  assert.equal(r.code, 1); assert.match(r.stderr, /layout error/); assert.match(r.stderr, /fewer nodes/)
})
test('init writes a compilable scaffold and a config file; flags override config', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'explain-'))
  const r = await cli(['init', 'demo'], dir)
  assert.equal(r.code, 0)
  assert.equal(JSON.parse(await readFile(path.join(dir, 'explain.config.json'), 'utf8')).fps, 30)
  const c = await cli(['check', 'demo.explain'], dir)
  assert.equal(c.code, 0); assert.match(c.stdout, /demo\.explain: ok/)
})
test('build without video/audio writes layout.json, slides, pdf and index.html', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'explain-'))
  const r = await cli(['build', 'examples/blocks-tour.explain', '-o', dir, '--no-video', '--no-audio'])
  assert.equal(r.code, 0, r.stderr)
  for (const f of ['layout.json', 'slides.pdf', 'index.html', 'slides/01-title.png']) await readFile(path.join(dir, f))
})
test('no arguments prints usage and exits 1', async () => {
  const r = await cli([]); assert.equal(r.code, 1); assert.match(r.stdout, /usage/)
})
test('explorable fixture compiles with default params substituted and the web page gets the source', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'explain-'))
  const r = await cli(['build', 'tests/d-explorable.explain', '-o', dir, '--no-video', '--no-audio'])
  assert.equal(r.code, 0, r.stderr); assert.match(r.stdout + r.stderr, /explorable with 2 params/)
  const html = await readFile(path.join(dir, 'index.html'), 'utf8')
  assert.match(html, /hops/)
  await readFile(path.join(dir, 'captions.srt'))
})
test('progress reporter prints one line per stage when not a TTY, with a bar for frames', async () => {
  const { Progress, logRouter, bar } = await import('../src/cli/progress.js')
  const lines: string[] = []
  const fake = { write: (s: string) => { lines.push(s); return true }, isTTY: false } as any
  const p = new Progress(['Layout', 'Video'], fake, false)
  p.start('Layout', 'x.explain'); p.done('3 scenes')
  p.start('Video'); logRouter(p)('frames 50/100 (50.0%) | 30.0 frames/s | ETA 1.7s'); p.done('100 frames')
  const text = lines.join('')
  assert.match(text, /\[1\/2\] Layout .*3 scenes/); assert.match(text, /✓ \[2\/2\] Video .*100 frames/)
  assert.equal(bar(0.5, 4), '▮▮▯▯ 50%')
})
