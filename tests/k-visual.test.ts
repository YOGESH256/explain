import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Canvas } from 'skia-canvas'
import { parseDocument, DslError } from '../src/core/dsl.js'
import { layoutAll, setLayoutHost, LayoutError } from '../src/core/layout.js'
import { skiaMeasurer } from '../src/core/measure-node.js'
import { checkAll } from '../src/core/verify.js'
import { iconFor, stripIcon } from '../src/core/icons.js'
import { iconDataUri } from '../src/core/icons-node.js'
import { drawScene, IMAGES } from '../src/core/draw.js'
import { print } from '../src/core/print.js'

test('icon keywords: explicit @name wins, keywords match, plurals fold, unknown gives nothing', () => {
  assert.equal(iconFor('@rocket Launch day'), 'rocket'); assert.equal(stripIcon('@rocket Launch day'), 'Launch day')
  assert.equal(iconFor('API Server'), 'server'); assert.equal(iconFor('Databases'), 'database'); assert.equal(iconFor('Zorblax'), undefined)
  assert.match(iconDataUri('database', '#fff')!, /^data:image\/svg\+xml;base64,/); assert.equal(iconDataUri('no-such-icon', '#fff'), undefined)
})

test('flow nodes and grid cards get icon elements that stay inside their boxes; icons: off removes them', () => {
  setLayoutHost({ icons: iconDataUri })
  const src = 'flow: Browser -> Server -> Database\ngrid:\n  - Cloud | a\n  - Lock | b\n'
  const scenes = layoutAll(parseDocument(src).scenes, skiaMeasurer)
  let count = 0
  for (const sc of scenes) for (const ic of sc.elems) {
    if (ic.type !== 'image') continue
    count++
    const owner = sc.elems.filter((e) => e.type === 'rect' && e.item === ic.item).sort((a, b) => b.box.w * b.box.h - a.box.w * a.box.h)[0]
    assert.ok(ic.box.x >= owner.box.x && ic.box.x + ic.box.w <= owner.box.x + owner.box.w && ic.box.y >= owner.box.y && ic.box.y + ic.box.h <= owner.box.y + owner.box.h, `${ic.id} inside ${owner.id}`)
  }
  assert.equal(count, 5)
  const off = layoutAll(parseDocument('icons: off\n' + src).scenes, skiaMeasurer, parseDocument('icons: off\n' + src).meta)
  assert.equal(off.flatMap((s) => s.elems.filter((e) => e.type === 'image')).length, 0)
  assert.equal(checkAll(scenes, 30).violations.length, 0)
})

test('chart, number and image parse, validate, print and lay out with zero violations', async () => {
  setLayoutHost({ icons: iconDataUri, imageSize: () => ({ w: 1200, h: 800 }) })
  const d = parseDocument(await readFile('examples/visual-tour.explain', 'utf8'))
  assert.deepEqual(d.scenes.map((s) => s.kind), ['title', 'flow', 'image', 'chart', 'chart', 'chart', 'number', 'grid'])
  assert.equal(d.meta.background, 'dots')
  const num = d.scenes[6] as any; assert.equal(num.value, 8760); assert.equal(num.suffix, 'hours')
  const scenes = layoutAll(d.scenes, skiaMeasurer, d.meta)
  assert.equal(checkAll(scenes, 30).violations.length, 0)
  const img = scenes[2].elems.find((e) => e.type === 'image')!
  assert.ok(Math.abs(img.box.w / img.box.h - 1.5) < 1e-6, 'image keeps its aspect')
  const bars = scenes[3].elems.filter((e) => e.id.startsWith('bar'))
  assert.equal(bars.length, 5); assert.ok(bars[3].box.h > bars[0].box.h, 'taller bar for the larger value')
  const re = parseDocument(print(d)); assert.deepEqual(re.scenes.map((s) => s.kind), d.scenes.map((s) => s.kind))
  assert.throws(() => parseDocument('chart: donut\n  - a | 1\n  - b | 2\n'), DslError)
  assert.throws(() => parseDocument('chart: bar\n  - a | x\n  - b | 2\n'), DslError)
  assert.throws(() => parseDocument('number: nothing here\n'), DslError)
  setLayoutHost({ imageSize: () => undefined })
  assert.throws(() => layoutAll(parseDocument('image: missing.png\n').scenes, skiaMeasurer), LayoutError)
})

test('backgrounds paint differently and the number counts up during its entrance', () => {
  const draw = (bg: any, t: number) => {
    const [s] = layoutAll(parseDocument('number: 1,000 things\n').scenes, skiaMeasurer, { theme: 'dark', aspect: '16:9', background: bg })
    const c = new Canvas(1920, 1080), ctx = c.getContext('2d'); drawScene(ctx, s, t, 1); return ctx.getImageData(0, 0, 1920, 1080).data
  }
  const plain = draw('plain', 5), dots = draw('dots', 5), soft = draw('soft', 5)
  assert.notEqual(Buffer.compare(Buffer.from(plain), Buffer.from(dots)), 0); assert.notEqual(Buffer.compare(Buffer.from(soft), Buffer.from(plain)), 0)
  assert.notEqual(Buffer.compare(Buffer.from(draw('plain', 0.15)), Buffer.from(plain)), 0, 'mid-count frame differs from the final value')
  void IMAGES
})
