// What a script writer (human or agent) hits first: every reference by name works without the icon prefix,
// every mistake comes back as one line with a line number, and dates on a timeline are not read as quantities.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseDocument, DslError } from '../src/core/dsl.js'
import { layoutAll, setLayoutHost } from '../src/core/layout.js'
import { iconDataUri } from '../src/core/icons-node.js'
import { skiaMeasurer } from '../src/core/measure-node.js'
import type { ResolvedScene } from '../src/core/types.js'
import { openRouterClient, geminiClient } from '../src/llm/client.js'

const layout = (src: string): ResolvedScene[] => { const d = parseDocument(src); setLayoutHost({ icons: iconDataUri }); return layoutAll(d.scenes, skiaMeasurer, d.meta) }
const dslLine = (src: string, line: number, re: RegExp) => assert.throws(() => parseDocument(src), (e: unknown) => e instanceof DslError && e.line === line && re.test(e.message))

// ---------- nodes with a forced icon are still referred to by their name ----------

test('flow: an item names its node without repeating the @icon', () => {
  const d = parseDocument('flow: @server Client -> @cloud Cache\n  - Client :: The client asks.\n  - cache :: The cache answers.\n')
  const s = d.scenes[0]
  assert.equal(s.kind, 'flow')
  assert.deepEqual((s as { nodeSay?: (string | null)[] }).nodeSay, ['The client asks.', 'The cache answers.'])
})
test('flow: an item may still repeat the @icon', () => {
  const d = parseDocument('flow: @server Client -> @cloud Cache\n  - @server Client :: The client asks.\n')
  assert.deepEqual((d.scenes[0] as { nodeSay?: (string | null)[] }).nodeSay, ['The client asks.', null])
})
test('flow: an unknown item is an error that lists the node names without icons', () => {
  assert.throws(() => parseDocument('flow: @server Client -> @cloud Cache\n  - Server :: x\n'),
    (e: unknown) => e instanceof DslError && /"Server"/.test(e.message) && /\(Client, Cache\)/.test(e.message))
})
test('zoom: the target names a node without repeating the @icon', () => {
  const scenes = layout('flow: @server Client -> @cloud Cache -> @globe Web\n\nzoom: Cache\n  note: Kept close to the user.\n')
  assert.equal(scenes[1].kind, 'zoom')
})
test('zoom: an unknown target is a syntax error on the zoom line, listing the nodes', () => {
  dslLine('flow: @server Client -> @cloud Cache\n\nzoom: Database\n', 3, /"Database".*\(Client, Cache\)/)
})
test('zoom: without a flow before it is a syntax error on the zoom line', () => {
  dslLine('title: Hello\n\nzoom: Cache\n', 3, /flow/)
})

// ---------- timeline: only plain quantities in one unit are placed to scale ----------

const ticks = (scene: ResolvedScene) => scene.elems.filter((e) => e.type === 'text' && /^when\d/.test(e.id)).map((e) => e.box.x + e.box.w / 2)
const gaps = (xs: number[]) => xs.slice(1).map((x, i) => x - xs[i])

test('timeline: dates in different months are spaced evenly, not by their day number', () => {
  const [scene] = layout('timeline: Arrival\n  - 1 Jun | Kerala\n  - 11 Jun | Mumbai\n  - 27 Jun | Delhi\n  - 8 Jul | All\n')
  const g = gaps(ticks(scene))
  assert.equal(g.length, 3)
  assert.ok(Math.min(...g) > 0.8 * Math.max(...g), `uneven gaps: ${g.map((v) => v.toFixed(0))}`)
})
test('timeline: quantities in one unit are placed to scale', () => {
  const [scene] = layout('timeline: Latency\n  - 0 ms | Start\n  - 50 ms | Lookup\n  - 200 ms | Done\n')
  const g = gaps(ticks(scene))
  assert.ok(g[1] > 2 * g[0], `expected the second gap about three times the first: ${g.map((v) => v.toFixed(0))}`)
})
test('timeline: plain years are still placed to scale', () => {
  const [scene] = layout('timeline: History\n  - 2000 | A\n  - 2002 | B\n  - 2012 | C\n')
  const g = gaps(ticks(scene))
  assert.ok(g[1] > 2 * g[0], `gaps: ${g.map((v) => v.toFixed(0))}`)
})
test('timeline: values that go down are spaced evenly', () => {
  const [scene] = layout('timeline: Countdown\n  - 30 | A\n  - 20 | B\n  - 1 | C\n  - 0 | D\n')
  const g = gaps(ticks(scene))
  assert.ok(Math.min(...g) > 0.8 * Math.max(...g), `uneven gaps: ${g.map((v) => v.toFixed(0))}`)
})

// ---------- a rejected model key says which key and where to fix it ----------

const reply = (status: number, body: string) => (async () => new Response(body, { status })) as unknown as typeof fetch

test('openrouter: a rejected key names OPENROUTER_API_KEY and .env, without the raw response body', async () => {
  const c = openRouterClient('dead', 'some/model', reply(401, '{"error":{"message":"User not found.","code":401}}'))
  await assert.rejects(c.complete('s', 'u'), (e: Error) => /OPENROUTER_API_KEY/.test(e.message) && /\.env/.test(e.message) && /openrouter\.ai\/keys/.test(e.message) && !/\{"error"/.test(e.message))
})
test('gemini: a rejected key names GEMINI_API_KEY and .env', async () => {
  const c = geminiClient('dead', 'some-model', reply(403, '{"error":{"message":"API key not valid"}}'))
  await assert.rejects(c.complete('s', 'u'), (e: Error) => /GEMINI_API_KEY/.test(e.message) && /\.env/.test(e.message))
})
test('openrouter: other failures keep the provider message', async () => {
  const c = openRouterClient('k', 'some/model', reply(400, '{"error":{"message":"bad model"}}'))
  await assert.rejects(c.complete('s', 'u'), /HTTP 400.*bad model/)
})

// ---------- `check` tells a writer who cannot see the frame which icon each label got ----------

import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

const run = promisify(execFile)
const checkCli = async (src: string) => {
  const f = path.join(await mkdtemp(path.join(tmpdir(), 'explain-agent-')), 'a.explain')
  await writeFile(f, src)
  return run(process.execPath, ['--import', 'tsx', path.resolve('src/cli/index.ts'), 'check', f]).catch((e) => ({ stdout: String(e.stdout ?? ''), stderr: String(e.stderr ?? '') }))
}

test('check: lists the icon each flow node and grid card got, and marks the ones with none', async () => {
  const r = await checkCli('flow: @syringe Vaccine -> Antibodies -> Memory cells\n\ngrid: Why\n  - Server | one\n  - Zzyzx | two\n')
  assert.match(r.stdout, /icons: Vaccine=syringe, Antibodies=none, Memory cells=memory-stick/)
  assert.match(r.stdout, /icons: Server=server, Zzyzx=none/)
})
test('check: a forced icon that does not exist is a warning naming the label', async () => {
  const r = await checkCli('flow: @notanicon Thing -> @cloud Cache\n')
  assert.match(r.stderr, /scene 1: unknown icon "@notanicon" on "Thing"/)
  assert.match(r.stdout, /icons: Thing=none, Cache=cloud/)
})
test('check: with "icons: off" no icon line is printed', async () => {
  const r = await checkCli('icons: off\n\nflow: Server -> Cloud\n')
  assert.doesNotMatch(r.stdout, /icons:/)
})

// ---------- the agent skill stays true to the compiler ----------

import { readFileSync } from 'node:fs'

const skillRef = readFileSync('skills/explain-video/reference.md', 'utf8')

test('skill: the example in the reference compiles and lays out', () => {
  const example = /## Complete example\n\n```\n([\s\S]*?)\n```/.exec(skillRef)?.[1]
  assert.ok(example, 'reference.md has a complete example')
  const scenes = layout(example + '\n')
  assert.ok(scenes.length >= 6)
})
test('skill: the reference documents every scene kind the parser accepts', () => {
  const kinds = /const SCENE_KINDS = new Set\(\[([^\]]+)\]\)/.exec(readFileSync('src/core/dsl.ts', 'utf8'))![1].split(',').map((k) => k.trim().replace(/'/g, ''))
  assert.ok(kinds.length >= 22)
  for (const k of kinds) assert.ok(skillRef.includes(`| \`${k}\` |`), `reference.md has no row for "${k}"`)
})
test('skill: SKILL.md has a name and a description that says when to use it', () => {
  const md = readFileSync('skills/explain-video/SKILL.md', 'utf8'), fm = /^---\n([\s\S]*?)\n---/.exec(md)?.[1] ?? ''
  assert.match(fm, /^name: explain-video$/m)
  assert.match(fm, /^description: Use when /m)
  assert.ok(fm.length < 1024)
})

// ---------- the length `check` reports is the length of the video, transitions included ----------

test('check: the reported total includes transition time', async () => {
  const r = await checkCli('transitions: pan\n\ntitle: One\n  say: First scene says a few words here.\n\nlist: Two\n  say: Second scene.\n  - a\n  - b\n\ntitle: Three\n  say: Third scene ends it.\n')
  const head = Number(/scenes, about ([\d.]+)s,/.exec(r.stdout)?.[1])
  const sceneSum = [...r.stdout.matchAll(/^\s+\d+\. \w+\s+([\d.]+)s/gm)].reduce((a, m) => a + Number(m[1]), 0)
  const transSum = [...r.stdout.matchAll(/↳ \w+ ([\d.]+)s/g)].reduce((a, m) => a + Number(m[1]), 0)
  assert.ok(transSum > 1, `expected two pans, got ${transSum}s of transitions:\n${r.stdout}`)
  assert.ok(Math.abs(head - (sceneSum + transSum)) < 0.15, `header says ${head}s, scenes ${sceneSum.toFixed(1)}s + transitions ${transSum.toFixed(1)}s`)
})

// ---------- the length estimated before any speech exists is close to the spoken length ----------
// Measured on 104 Kokoro clips (en and hi): a clip lasts about 0.31 s per word plus 0.85 s, and every cue adds a 0.35 s gap.

const sceneSeconds = (scenes: ResolvedScene[]) => scenes.reduce((a, s) => a + (s.estDur ?? s.dur), 0)

test('estimate: a scene of four one-word cues is not estimated as if it were four words in one breath', () => {
  const [scene] = layout('steps: Four stages\n  - Parse | a :: Parse.\n  - Solve | b :: Solve.\n  - Verify | c :: Verify.\n  - Render | d :: Render.\n')
  assert.ok(scene.estDur! > 6, `estimated ${scene.estDur}s; four cues take about 1.5 s each when spoken`)
})
test('estimate: showcase scripts are estimated within 12 percent of their measured narrated length', () => {
  // measured: `explain build`, Narration line, seconds of scenes with kokoro voices on 2026-12-11
  const measured: Record<string, number> = { 'explain-intro': 98.4, 'upi-payments': 97.8, 'monsoon-hindi': 103.5 }
  for (const [name, real] of Object.entries(measured)) {
    const est = sceneSeconds(layout(readFileSync(`examples/showcase/${name}.explain`, 'utf8')))
    assert.ok(Math.abs(est - real) / real < 0.12, `${name}: estimated ${est.toFixed(1)}s, measured ${real}s`)
  }
})

// ---------- portrait: the hint names what fits in a narrow frame ----------

test('flow in 9:16 that cannot fit: the hint says three nodes and offers steps', () => {
  assert.throws(() => layout('aspect: 9:16\n\nflow: Parse -> Solve -> Verify -> Render -> Publish\n'),
    (e: Error) => /cannot fit/.test(e.message) && /3 nodes/.test(e.message) && /steps/.test(e.message))
})
test('flow in 16:9 that cannot fit keeps the general hint', () => {
  assert.throws(() => layout('flow: ' + Array.from({ length: 12 }, (_, i) => `A very long node label number ${i}`).join(' -> ') + '\n'),
    (e: Error) => /cannot fit/.test(e.message) && /fewer nodes or shorter labels/.test(e.message) && !/3 nodes/.test(e.message))
})

test('check: the summary names the style when one is set, not the theme it overrides', async () => {
  const r = await checkCli('style: paper\n\ntitle: Hello\n  say: Hi there.\n')
  assert.match(r.stdout, /16:9 paper/)
  assert.doesNotMatch(r.stdout, /16:9 dark/)
})

// ---------- the estimate is for display; it must never pad a narrated scene with silence ----------

import { narrate, type TtsEngine } from '../src/tts/index.js'
import { FADE } from '../src/core/draw.js'

test('narration: a scene lasts as long as its speech, not as long as the estimate', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'explain-narr-'))
  // a voice a little quicker than the estimate assumes: 0.31 s per word plus 0.25 s, against 0.31 s plus 0.85 s
  const engine: TtsEngine = { name: 'test-brisk-voice', ext: 'wav', synth: async (t, out) => { await run('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=24000:cl=mono', '-t', String(0.31 * t.trim().split(/\s+/).length + 0.25), out]) } }
  {
    const scenes = layout('steps: Four stages\n  - Parse | a :: First the script is parsed into scenes.\n  - Solve | b :: Then every box is solved by the constraint engine.\n  - Verify | c :: Then every single frame is verified.\n  - Render | d :: And finally the frames are rendered to video.\n')
    await narrate(scenes, path.join(dir, 'out', 'audio'), engine)
    const s = scenes[0], spoken = FADE + s.audio!.dur + 0.8
    assert.ok(s.estDur! > spoken + 1.5, `the estimate (${s.estDur}) should sit above this brisk voice (${spoken.toFixed(1)}) for the test to mean anything`)
    assert.ok(s.dur < spoken + 0.3, `scene lasts ${s.dur.toFixed(1)}s for ${spoken.toFixed(1)}s of speech: ${(s.dur - spoken).toFixed(1)}s of dead air`)
  }
})
