import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generate } from '../src/llm/generate.js'
import type { LlmClient } from '../src/llm/client.js'
import { geminiClient } from '../src/llm/client.js'
import { parseDocument } from '../src/core/dsl.js'

const good = {
  meta: { theme: 'dark', aspect: '16:9' },
  scenes: [
    { kind: 'title', text: 'How caches work', sub: 'Remembering answers', say: 'A cache remembers answers so you do not compute them twice.' },
    { kind: 'flow', nodes: ['App', 'Cache', 'Database'], title: 'Read path', say: 'The app asks the cache first, then the database.' },
    { kind: 'zoom', target: 'Cache', note: 'A hit returns in microseconds.', say: 'A hit is answered in microseconds.' },
    { kind: 'list', title: 'Remember', items: ['Hits are cheap', 'Misses cost a database call'], say: 'Hits are cheap, misses are not.' },
  ],
}
const fake = (answers: string[]): LlmClient & { calls: string[] } => {
  const calls: string[] = []
  return { name: 'fake', calls, async complete(system, user) { calls.push(user); return answers.shift() ?? '' } }
}

test('outline then JSON, printed to .explain, compiles', async () => {
  const c = fake(['1. title ...', JSON.stringify(good)])
  const r = await generate({ topic: 'caches', client: c })
  assert.equal(r.attempts, 1); assert.equal(r.doc.scenes.length, 4)
  assert.match(r.source, /^title: How caches work\n/m)
  assert.equal(parseDocument(r.source).scenes[2].kind, 'zoom')
})
test('invalid JSON then schema failure then good: three attempts, feedback carries the error', async () => {
  const bad = { ...good, scenes: [{ kind: 'flow', nodes: ['only one'] }] }
  const c = fake(['outline', '```json\nnot json', JSON.stringify(bad), JSON.stringify(good)])
  const r = await generate({ topic: 'caches', client: c })
  assert.equal(r.attempts, 3)
  assert.match(c.calls[2], /not valid JSON/); assert.match(c.calls[3], /schema errors/)
})
test('layout-impossible document is fed back to the model', async () => {
  // 120 wide glyphs with no spaces: allowed by the schema, but wider than the frame even at the minimum font size
  const huge = { ...good, scenes: [{ kind: 'equation', expr: 'W'.repeat(120), say: 'x' }] }
  const c = fake(['outline', JSON.stringify(huge), JSON.stringify(good)])
  const r = await generate({ topic: 'caches', client: c })
  assert.equal(r.attempts, 2); assert.match(c.calls[2], /compile error/)
})
test('gives up after maxAttempts with a clear message', async () => {
  const c = fake(['outline', 'x', 'y'])
  await assert.rejects(generate({ topic: 't', client: c, maxAttempts: 2 }), /after 2 attempts/)
})
test('gemini client posts the expected request shape and reads the text', async () => {
  let captured: any
  const fetchFn: any = async (url: string, init: any) => { captured = { url, init }; return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: '{"a":1}' }] } }] }) } }
  const c = geminiClient('KEY', 'gemini-2.5-flash', fetchFn)
  assert.equal(await c.complete('sys', 'usr', { json: true }), '{"a":1}')
  assert.match(captured.url, /gemini-2\.5-flash:generateContent$/)
  assert.equal(captured.init.headers['x-goog-api-key'], 'KEY')
  const body = JSON.parse(captured.init.body)
  assert.equal(body.generationConfig.responseMimeType, 'application/json'); assert.equal(body.system_instruction.parts[0].text, 'sys')
})
test('openrouter client posts an OpenAI-style chat request with json_object mode', async () => {
  const { openRouterClient } = await import('../src/llm/client.js')
  let captured: any
  const fetchFn: any = async (url: string, init: any) => { captured = { url, init }; return { ok: true, json: async () => ({ choices: [{ message: { content: '{"b":2}' } }] }) } }
  const c = openRouterClient('KEY', 'google/gemini-2.5-flash', fetchFn)
  assert.equal(await c.complete('sys', 'usr', { json: true }), '{"b":2}')
  assert.match(captured.url, /openrouter\.ai\/api\/v1\/chat\/completions$/)
  assert.equal(captured.init.headers.authorization, 'Bearer KEY')
  const body = JSON.parse(captured.init.body)
  assert.equal(body.response_format.type, 'json_object'); assert.equal(body.messages[0].role, 'system'); assert.equal(body.model, 'google/gemini-2.5-flash')
})
