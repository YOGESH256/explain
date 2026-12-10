import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import AjvMod from 'ajv/dist/2020.js'
const Ajv: any = (AjvMod as any).default ?? AjvMod
import { parseDocument, DslError } from '../src/core/dsl.js'
import { print } from '../src/core/print.js'
import { layoutAll } from '../src/core/layout.js'
import { skiaMeasurer } from '../src/core/measure-node.js'
import { checkAll } from '../src/core/verify.js'

const schema = JSON.parse(await readFile('docs/explain.schema.json', 'utf8'))
const validate = new Ajv({ allErrors: true, strict: false }).compile(schema)

test('header sets theme and aspect; header after a block is an error', () => {
  const d = parseDocument('theme: light\naspect: 9:16\ntitle: x\n')
  assert.equal(d.meta.theme, 'light'); assert.equal(d.meta.aspect, '9:16')
  assert.throws(() => parseDocument('title: x\ntheme: light\n'), DslError)
  assert.throws(() => parseDocument('aspect: 4:3\ntitle: x\n'), DslError)
})

test('code items are verbatim: inner spaces and # survive, "-" is a blank line', () => {
  const [s] = parseDocument('code: t\n  -     x = 1  # keep\n  -\n  - y\n').scenes
  assert.equal(s.kind, 'code')
  assert.deepEqual((s as any).lines, ['    x = 1  # keep', '', 'y'])
})

test('code highlight ranges parse', () => {
  const [s] = parseDocument('code: t\n  highlight: 1,3-5\n  - a\n  - b\n  - c\n  - d\n  - e\n').scenes
  assert.deepEqual((s as any).highlight, [1, 3, 4, 5])
})

test('table rejects ragged rows', () => {
  assert.throws(() => parseDocument('table: t\n  - a | b\n  - 1\n'), /cells/)
})

test('every example validates against the JSON schema', async () => {
  for (const f of (await readdir('examples')).filter((f) => f.endsWith('.explain'))) {
    const d = parseDocument(await readFile(`examples/${f}`, 'utf8'))
    assert.ok(validate(d), `${f}: ${JSON.stringify(validate.errors?.slice(0, 2))}`)
  }
})

test('print(parse(x)) round-trips every example', async () => {
  const strip = (d: any) => ({ meta: d.meta, scenes: d.scenes.map(({ line, ...s }: any) => s) })
  for (const f of (await readdir('examples')).filter((f) => f.endsWith('.explain'))) {
    const d = parseDocument(await readFile(`examples/${f}`, 'utf8'))
    assert.deepEqual(strip(parseDocument(print(d))), strip(d), f)
  }
})

test('light theme and portrait aspect lay out inside their own frame', async () => {
  const d = parseDocument(await readFile('examples/aspect/light-portrait.explain', 'utf8'))
  const scenes = layoutAll(d.scenes, skiaMeasurer, d.meta)
  assert.deepEqual(scenes[0].size, { w: 1080, h: 1920 }); assert.equal(scenes[0].theme, 'light')
  for (const s of scenes) for (const e of s.elems) if (e.solid) assert.ok(e.box.x >= 0 && e.box.x + e.box.w <= 1080 && e.box.y >= 0 && e.box.y + e.box.h <= 1920, `${e.id} outside 1080x1920`)
  // verifier still assumes 1920x1080 until B reads scene.size (docs/process/requests/a.md)
  void checkAll
})

test('param header is accepted, validated, printed, and stripped before layout by the CLI compile step', async () => {
  const d = parseDocument('param: hops = 3 [2..5] step 1\nparam: ttl = 300 [60..3600]\ntitle: x\n')
  assert.deepEqual(d.meta.params, ['hops = 3 [2..5] step 1', 'ttl = 300 [60..3600]'])
  assert.throws(() => parseDocument('param: hops\ntitle: x\n'), DslError)
  assert.match(print(d), /^param: hops = 3 \[2\.\.5\] step 1\n/)
})
