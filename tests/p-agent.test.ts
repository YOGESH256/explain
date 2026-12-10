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
