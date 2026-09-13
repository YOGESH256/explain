import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { parseDocument, DslError } from '../src/core/dsl.js'
import { layoutAll, setLayoutHost } from '../src/core/layout.js'
import { skiaMeasurer } from '../src/core/measure-node.js'
import { checkAll } from '../src/core/verify.js'
import { texToSvg } from '../src/core/math-node.js'
import { iconDataUri } from '../src/core/icons-node.js'
import { print } from '../src/core/print.js'
import { STYLES } from '../src/core/types.js'

test('TeX renders to an SVG data URI with a sane aspect; errors fall back to text', () => {
  const ok = texToSvg(String.raw`\frac{a}{b} + \sum_{i=1}^{n} x_i`, '#fff')!
  assert.match(ok.src, /^data:image\/svg\+xml;base64,/); assert.ok(ok.aspect > 1 && ok.aspect < 10)
  setLayoutHost({ math: texToSvg })
  const [eq] = layoutAll(parseDocument('equation: E = mc^2\n  caption: c\n').scenes, skiaMeasurer)
  const img = eq.elems.find((e) => e.type === 'image')!
  assert.ok(img && Math.abs(img.box.w / img.box.h - ok.aspect) > 0, 'equation is an image')
  setLayoutHost({})
  const [txt] = layoutAll(parseDocument('equation: E = mc^2\n').scenes, skiaMeasurer)
  assert.ok(txt.elems.some((e) => e.type === 'text' && e.id === 'expr'), 'no math host: plain text')
})

test('tree: depth from indentation, one root, no skipped levels; parent centred over children; no overlaps', () => {
  const d = parseDocument('tree: T\n  - Root\n    - A\n      - A1\n      - A2\n    - B\n')
  const t = d.scenes[0] as any
  assert.deepEqual(t.nodes.map((n: any) => [n.label, n.depth]), [['Root', 0], ['A', 1], ['A1', 2], ['A2', 2], ['B', 1]])
  assert.throws(() => parseDocument('tree: T\n  - Root\n      - Skips\n'), DslError)
  assert.throws(() => parseDocument('tree: T\n  - R1\n  - R2\n'), DslError)
  setLayoutHost({ icons: iconDataUri })
  const [s] = layoutAll(d.scenes, skiaMeasurer)
  const box = (id: string) => s.elems.find((e) => e.id === id)!.box
  const a = box('tnode1'), a1 = box('tnode2'), a2 = box('tnode3')
  assert.ok(Math.abs(a.x + a.w / 2 - (a1.x + a2.x + a2.w) / 2) < 1, 'A centred over A1..A2')
  assert.ok(a1.y > a.y + a.h, 'children below parent')
  assert.equal(checkAll([s], 30).violations.length, 0)
  assert.match(print(d), /^    - A\n      - A1/m)
})

test('cells: array is square and tightly packed, stack is not square, highlight and index parse', () => {
  const d = parseDocument('cells: array\n  highlight: 2,4-5\n  - 1\n  - 2\n  - 3\n  - 4\n  - 5\ncells: stack\n  index: off\n  - a long value\n  - b\n')
  const arr = d.scenes[0] as any, st = d.scenes[1] as any
  assert.deepEqual(arr.highlight, [2, 4, 5]); assert.equal(st.indexed, false)
  const [sa, ss] = layoutAll(d.scenes, skiaMeasurer)
  const cells = sa.elems.filter((e) => e.id.startsWith('cell') && e.type === 'rect')
  assert.equal(cells.length, 5); assert.ok(Math.abs(cells[0].box.w - cells[0].box.h) < 1e-6)
  for (let i = 1; i < 5; i++) assert.ok(Math.abs(cells[i].box.x - (cells[i - 1].box.x + cells[i - 1].box.w + 10)) < 1e-6, 'packed with a 10px gap')
  const sc = ss.elems.filter((e) => e.id.startsWith('cell') && e.type === 'rect')
  assert.ok(sc[0].box.w > sc[0].box.h, 'stack cells are wide, not square')
  assert.throws(() => parseDocument('cells: ring\n  - 1\n'), DslError)
})

test('style playbook changes the palette and fonts, and lands on the resolved scene', () => {
  const d = parseDocument('style: chalk\ntitle: x\n')
  const [s] = layoutAll(d.scenes, skiaMeasurer, d.meta)
  assert.equal(s.palette?.bg, STYLES.chalk.bg)
  assert.match(s.elems.find((e) => e.type === 'text')!.font as string, /Chalkboard/)
  assert.throws(() => parseDocument('style: disco\ntitle: x\n'), DslError)
})

test('structures example: all kinds, zero violations, round-trips', async () => {
  setLayoutHost({ icons: iconDataUri, math: texToSvg })
  const d = parseDocument(await readFile('examples/structures.explain', 'utf8'))
  assert.deepEqual(d.scenes.map((s) => s.kind), ['title', 'equation', 'cells', 'cells', 'tree', 'equation'])
  const scenes = layoutAll(d.scenes, skiaMeasurer, d.meta)
  assert.equal(checkAll(scenes, 30).violations.length, 0)
  assert.deepEqual(parseDocument(print(d)).scenes.map((s) => s.kind), d.scenes.map((s) => s.kind))
})
