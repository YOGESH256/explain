import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, mkdir, writeFile, readFile, copyFile, symlink, chmod, access, readdir } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { parseDocument, DslError } from '../src/core/dsl.js'
import { macSayEngine, audioDuration } from '../src/tts/index.js'
import { Sidecar } from '../src/tts/sidecar.js'
import { watch } from '../src/cli/watch.js'
import { DEFAULTS } from '../src/cli/config.js'

const run = promisify(execFile)
const ROOT = process.cwd()
const CLI = path.resolve('src/cli/index.ts')
type Result = { stdout: string; stderr: string; code: number }
/** Run the CLI in a child Node process; `env` is merged over the current environment. */
const cli = (args: string[], env: Record<string, string> = {}): Promise<Result> =>
  run(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: ROOT, env: { ...process.env, ...env } })
    .then((r) => ({ ...r, code: 0 }))
    .catch((e) => ({ stdout: String(e.stdout ?? ''), stderr: String(e.stderr ?? ''), code: typeof e.code === 'number' ? e.code : -1 }))
const tmp = (name = 'explain-p-') => mkdtemp(path.join(tmpdir(), name))
const exists = (p: string) => access(p).then(() => true, () => false)
const mac = process.platform === 'darwin'
const noStack = (r: Result) => assert.doesNotMatch(r.stderr, /\n\s+at .*\(?.*:\d+:\d+\)?/, 'no raw stack trace')

/** A stand-in for the Python sidecar. `body` is the JavaScript run for every request line `m`. */
async function fakeSidecar(dir: string, body: string, prelude = '') {
  const f = path.join(dir, 'fake-sidecar')
  await writeFile(f, `#!/usr/bin/env node\nconst fs = require('fs')\n${prelude}\nrequire('readline').createInterface({ input: process.stdin }).on('line', (l) => { const m = JSON.parse(l); ${body} })\n`)
  await chmod(f, 0o755)
  return f
}
const reply401 = `console.log(JSON.stringify({ id: m.id, ok: false, error: 'RepositoryNotFoundError: 401 Client Error.\\nRepository Not Found for url: https://huggingface.co/hexgrad/Kokoro-82M/resolve/main/config.json.\\nOAuth token has expired' }))`

// ---------- 1. narration text can never be read as a `say` option ----------

test('say: narration that starts with a dash is spoken, not parsed as an option', { skip: !mac && 'macOS say only' }, async () => {
  const out = path.join(await tmp(), 'a.aiff')
  await macSayEngine('Samantha').synth('-10 degrees is cold.', out)
  assert.ok((await audioDuration(out)) > 0.5)
})

test('say: "-f/etc/hosts" is read out as text, the file is not opened', { skip: !mac && 'macOS say only' }, async () => {
  const out = path.join(await tmp(), 'b.aiff')
  await macSayEngine('Samantha').synth('-f/etc/hosts', out)
  assert.ok((await audioDuration(out)) < 6, 'a few words, not the contents of /etc/hosts')
})

// ---------- 2. the default voice must not make a first build fail ----------

test('build: when the default Kokoro voice cannot load, English falls back to the system voice with a notice', { skip: !mac && 'needs macOS say' }, async () => {
  const dir = await tmp(), f = path.join(dir, 'a.explain'), out = path.join(dir, 'out')
  await writeFile(f, 'title: Hello\n  say: Hi there.\n')
  const r = await cli([f, '-o', out, '--no-video', '--no-web'], { EXPLAIN_TTS_PY: await fakeSidecar(dir, reply401), EXPLAIN_CACHE: path.join(dir, 'cache') })
  assert.equal(r.code, 0, r.stderr)
  assert.match(r.stderr, /say:Samantha/)
  assert.match(r.stderr, /kokoro:af_heart/)
  assert.ok((await readdir(path.join(out, 'audio'))).some((n) => n.endsWith('.aiff')), 'system-voice clip written')
})

test('build: a voice the user asked for is never swapped; the failure explains the stale Hugging Face login', async () => {
  const dir = await tmp(), f = path.join(dir, 'a.explain'), out = path.join(dir, 'out')
  await writeFile(f, 'title: Hello\n  say: Hi there.\n')
  const r = await cli([f, '-o', out, '--no-video', '--no-web', '--voice', 'kokoro:af_heart'], { EXPLAIN_TTS_PY: await fakeSidecar(dir, reply401), EXPLAIN_CACHE: path.join(dir, 'cache') })
  assert.equal(r.code, 1)
  assert.match(r.stderr, /hf auth logout/)
  assert.match(r.stderr, /--voice say:/)
  assert.equal(await exists(path.join(out, 'audio')), false)
})

test('build: Hindi never falls back to an English system voice', async () => {
  const dir = await tmp(), f = path.join(dir, 'a.explain'), out = path.join(dir, 'out')
  await writeFile(f, 'lang: hi\ntitle: नमस्ते\n  say: नमस्ते दुनिया.\n')
  const r = await cli([f, '-o', out, '--no-video', '--no-web'], { EXPLAIN_TTS_PY: await fakeSidecar(dir, reply401), EXPLAIN_CACHE: path.join(dir, 'cache') })
  assert.equal(r.code, 1)
  assert.match(r.stderr, /narration failed \(kokoro:hf_alpha\)/)
  assert.doesNotMatch(r.stderr, /falling back/)
})

// ---------- 3. '#' inside text is text ----------

test('dsl: "#42" and "#general" inside an item are kept', () => {
  const d = parseDocument('list: Today\n  - Fix issue #42 today\n  - Use the #general channel\n')
  assert.deepEqual((d.scenes[0] as { items: string[] }).items, ['Fix issue #42 today', 'Use the #general channel'])
})
test('dsl: a hex accent needs no quotes', () => {
  assert.equal(parseDocument('accent: #ff8800\ntitle: Hi\n').meta.accent, '#ff8800')
})
test('dsl: " # note" after a value and a full-line "#" are still comments', () => {
  const d = parseDocument('# heading comment\nlist: Today # trailing\n  - One # why\n  # whole line\n  - Two\n')
  const s = d.scenes[0] as { title: string; items: string[] }
  assert.equal(s.title, 'Today'); assert.deepEqual(s.items, ['One', 'Two'])
})

// ---------- 4. the watch server answers only its own page ----------

const get = (port: number, p: string, headers: Record<string, string> = {}) => new Promise<{ status: number; body: string }>((resolve, reject) => {
  const req = request({ host: '127.0.0.1', port, path: p, headers }, (res) => { let body = ''; res.on('data', (c) => (body += c)); res.on('end', () => resolve({ status: res.statusCode ?? 0, body })) })
  req.on('error', reject); req.end()
})

test('watch: requests with a foreign Host or a cross-site Origin are refused; the local page still loads', async () => {
  const dir = await tmp(), f = path.join(dir, 'a.explain')
  await writeFile(f, 'title: Hello\n'); await writeFile(path.join(dir, 'secret.txt'), 'key')
  const w = await watch(f, { ...DEFAULTS, out: dir, port: 0 })
  try {
    const port = w.port
    assert.equal((await get(port, '/secret.txt', { host: 'attacker.example' })).status, 403, 'DNS rebinding: foreign Host')
    assert.equal((await get(port, '/secret.txt', { origin: 'https://attacker.example' })).status, 403, 'cross-site Origin')
    assert.equal((await get(port, '/secret.txt', { 'sec-fetch-site': 'cross-site' })).status, 403, 'cross-site fetch')
    const ok = await get(port, '/index.html'); assert.equal(ok.status, 200); assert.match(ok.body, /<canvas|<html/i)
    assert.equal((await get(port, '/', { host: `localhost:${port}` })).status, 200)
  } finally { await w.close() }
})

// ---------- 5. a misbehaving sidecar cannot stall the build ----------

test('sidecar: a request that times out kills the hung process so the next request gets a fresh one', async () => {
  const dir = await tmp(), marker = path.join(dir, 'started')
  // first launch hangs forever, every later launch answers
  const fake = await fakeSidecar(dir, `if (!hang) console.log(JSON.stringify({ id: m.id, ok: true, engines: ['fake'] }))`, `const hang = !fs.existsSync(${JSON.stringify(marker)}); fs.writeFileSync(${JSON.stringify(marker)}, '1')`)
  const old = process.env.EXPLAIN_TTS_PY; process.env.EXPLAIN_TTS_PY = fake
  const sc = new Sidecar()
  try {
    await assert.rejects(sc.request({ op: 'ping' }, 2000), /timed out/) // long enough for the fake to have started
    const r = await sc.request<{ engines: string[] }>({ op: 'ping' }, 5000)
    assert.deepEqual(r.engines, ['fake'])
  } finally { await sc.close(); if (old === undefined) delete process.env.EXPLAIN_TTS_PY; else process.env.EXPLAIN_TTS_PY = old }
})

const VENV_PY = path.resolve('tts/.venv/bin/python')
test('sidecar server: bytes that native code writes to stdout never reach the protocol channel', { skip: !existsSync(VENV_PY) && 'tts/.venv not installed' }, async () => {
  const driver = [
    'import os, sys',
    'from explain_tts import server',
    'def noisy(req):',
    '    os.write(1, b"native noise without a newline")',
    '    return {"ok": True}',
    'server.handle = noisy',
    'sys.exit(server.main())',
  ].join('\n')
  const p = spawn(VENV_PY, ['-c', driver], { cwd: path.resolve('tts'), stdio: ['pipe', 'pipe', 'pipe'] })
  let out = '', err = ''
  p.stdout.on('data', (c) => (out += c)); p.stderr.on('data', (c) => (err += c))
  p.stdin.end('{"id": 7, "op": "anything"}\n')
  await new Promise((res) => p.on('exit', res))
  assert.deepEqual(out.trim().split('\n').map((l) => JSON.parse(l)), [{ ok: true, id: 7 }])
  assert.match(err, /native noise/)
})

// ---------- 6. bad input is the user's error, with a line, never a "compiler bug" ----------

const dslLine = (src: string, line: number, re: RegExp) => assert.throws(() => parseDocument(src), (e: unknown) => e instanceof DslError && e.line === line && re.test(e.message))
test('dsl: "dur: abc" is a syntax error on its own line', () => dslLine('title: Hello\n  sub: x\n  dur: abc\n', 3, /dur/))
test('dsl: a zero or negative duration is rejected', () => dslLine('title: Hello\n  dur: -3\n', 2, /dur/))
test('dsl: chart "max: abc" is a syntax error', () => dslLine('chart: bar\n  max: abc\n  - a | 1\n  - b | 2\n', 2, /max/))
test('dsl: number "over: soon" and "from: abc" are syntax errors', () => {
  dslLine('number: 42\n  over: soon\n', 2, /over/)
  dslLine('number: 42\n  from: abc\n', 2, /from/)
})
test('dsl: valid numeric props still parse', () => {
  const d = parseDocument('number: 42\n  over: scene\n  from: 2\n  dur: 4.5\ntitle: Hi\n  dur: 3s\n')
  assert.deepEqual([d.scenes[0].dur, (d.scenes[0] as { over?: unknown }).over, (d.scenes[0] as { from?: number }).from, d.scenes[1].dur], [4.5, 'scene', 2, 3])
})

test('chart: value labels too wide for their columns are a layout error with a hint, not a verifier failure', async () => {
  const dir = await tmp(), f = path.join(dir, 'c.explain')
  await writeFile(f, 'chart: bar\n  title: Load by month\n  unit: requests per second\n' + Array.from({ length: 12 }, (_, i) => `  - M${i + 1} | ${1234567 + i * 100000}\n`).join(''))
  const r = await cli(['check', f])
  assert.equal(r.code, 1)
  assert.match(r.stderr, /c\.explain:1: layout error/); assert.match(r.stderr, /shorter unit/)
  assert.doesNotMatch(r.stderr, /compiler bug/)
})

test('cli: "--fps abc" is reported as a bad flag', async () => {
  const r = await cli(['check', 'examples/how-dns-works.explain', '--fps', 'abc'])
  assert.equal(r.code, 1); assert.match(r.stderr, /--fps/); noStack(r)
})

// ---------- 7. packaging and first-run failures ----------

test('bin: the packaged command runs from an install path that contains a space', async () => {
  const pkg = path.join(await tmp('explain sp ace-'), 'pkg')
  await mkdir(path.join(pkg, 'bin'), { recursive: true })
  await copyFile('bin/explain.js', path.join(pkg, 'bin', 'explain.js')); await copyFile('package.json', path.join(pkg, 'package.json'))
  for (const d of ['src', 'node_modules', 'tts', 'examples']) await symlink(path.resolve(d), path.join(pkg, d))
  const r = await run(process.execPath, [path.join(pkg, 'bin', 'explain.js'), 'check', 'examples/how-dns-works.explain'], { cwd: ROOT }).then((x) => ({ ...x, code: 0 }), (e) => ({ stdout: String(e.stdout), stderr: String(e.stderr), code: 1 }))
  assert.equal(r.code, 0, r.stderr); assert.match(r.stdout, /5 scenes/)
})

test('build: without ffmpeg the build stops before doing any work and says how to fix it', async () => {
  const dir = await tmp(), f = path.join(dir, 'a.explain'), out = path.join(dir, 'out'), emptyBin = path.join(dir, 'bin')
  await mkdir(emptyBin); await writeFile(f, 'title: Hello\n')
  const r = await cli([f, '-o', out, '--no-audio'], { PATH: emptyBin })
  assert.equal(r.code, 1)
  assert.match(r.stderr, /ffmpeg/); assert.match(r.stderr, /--no-video/); noStack(r)
  assert.equal(await exists(out), false, 'nothing published'); assert.equal(await exists(`${out}.building`), false, 'no staging folder left')
})

test('build: a failed build removes its staging folder and leaves the previous output alone', async () => {
  const dir = await tmp(), f = path.join(dir, 'a.explain'), out = path.join(dir, 'out')
  await mkdir(out); await writeFile(path.join(out, 'keep.txt'), 'old'); await writeFile(f, 'title: Hello\n  say: Hi.\n')
  const r = await cli([f, '-o', out, '--no-video', '--voice', 'piper:any'])
  assert.equal(r.code, 1); assert.match(r.stderr, /piper/)
  assert.equal(await exists(`${out}.building`), false, 'staging folder removed')
  assert.equal(await readFile(path.join(out, 'keep.txt'), 'utf8'), 'old')
})

// ---------- one video file in the output, not two ----------

test('build: the output holds video.mp4 only; the intermediate silent render is not left beside it', async () => {
  const dir = await tmp(), f = path.join(dir, 'a.explain'), out = path.join(dir, 'out')
  await writeFile(f, 'title: Hello\n  dur: 1\n')
  const r = await cli([f, '-o', out, '--no-audio', '--no-web', '--preview'])
  assert.equal(r.code, 0, r.stderr)
  const names = await readdir(out)
  assert.ok(names.includes('video.mp4'))
  assert.deepEqual(names.filter((n) => n.endsWith('.mp4')), ['video.mp4'])
})
