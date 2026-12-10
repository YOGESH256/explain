import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { parse } from '../src/core/dsl.js'
import { layoutAll, LayoutError } from '../src/core/layout.js'
import { skiaMeasurer } from '../src/core/measure-node.js'
import { checkAll } from '../src/core/verify.js'

test('every example compiles with zero violations at 30 fps', async () => {
  for (const f of (await readdir('examples')).filter((f) => f.endsWith('.explain'))) {
    const scenes = layoutAll(parse(await readFile(`examples/${f}`, 'utf8')), skiaMeasurer)
    const r = checkAll(scenes, 30)
    assert.equal(r.violations.length, 0, `${f}: ${JSON.stringify(r.violations.slice(0, 3))}`)
  }
})
test('impossible content is a LayoutError, never an overlap', () => {
  const src = 'flow: ' + Array.from({ length: 60 }, (_, i) => `VeryLongServiceName${i}`).join(' -> ')
  assert.throws(() => layoutAll(parse(src), skiaMeasurer), LayoutError)
})
test('text shrinks instead of overflowing', () => {
  const [s] = layoutAll(parse('title: ' + 'word '.repeat(60)), skiaMeasurer)
  const t = s.elems.find((e) => e.type === 'text')!
  assert.ok(t.box.x >= 96 && t.box.x + t.box.w <= 1920 - 96)
})
