import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parse, DslError } from '../src/core/dsl.js'

test('parses every block kind', () => {
  const s = parse(`title: A\n  sub: B\nflow: a -> b\nzoom: a\ncompare: L | R\n  - 1 | 2\ncallout: c\nlist: t\n  - i\nequation: e\ntimeline: t\n  - 1 | x\n  - 2 | y\n`)
  assert.deepEqual(s.map((x) => x.kind), ['title', 'flow', 'zoom', 'compare', 'callout', 'list', 'equation', 'timeline'])
})
test('reports line numbers on bad input', () => {
  assert.throws(() => parse('title: ok\nbogus: x\n'), (e: unknown) => e instanceof DslError && /line 2/.test(e.message))
})
test('quotes and comments', () => {
  const [t] = parse('# c\ntitle: "Hello: world"  # trailing\n  say: \'x\'\n')
  assert.equal(t.kind, 'title'); assert.equal((t as any).text, 'Hello: world'); assert.equal(t.say, 'x')
})
