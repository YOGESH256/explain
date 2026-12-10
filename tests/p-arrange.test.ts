// A flow is no longer one arrangement. When the single row cannot fit, or would shrink its labels too far, the
// compiler tries rows that snake and a column, and keeps the one with the largest text. Every arrangement is placed
// by the same solver under the same required rules, so the frame checks below must hold for all of them.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseDocument } from '../src/core/dsl.js'
import { layoutAll, setLayoutHost, LayoutError } from '../src/core/layout.js'
import { iconDataUri } from '../src/core/icons-node.js'
import { skiaMeasurer } from '../src/core/measure-node.js'
import { checkAll } from '../src/core/verify.js'
import type { ResolvedScene, Box, Elem } from '../src/core/types.js'

const layout = (src: string): ResolvedScene[] => { const d = parseDocument(src); setLayoutHost({ icons: iconDataUri }); return layoutAll(d.scenes, skiaMeasurer, d.meta) }
const nodes = (s: ResolvedScene): Box[] => s.elems.filter((e) => /^node\d+$/.test(e.id)).map((e) => e.box)
const labels = (s: ResolvedScene) => s.elems.filter((e): e is Extract<Elem, { type: 'text' }> => e.type === 'text' && /^label\d+$/.test(e.id))
const arrows = (s: ResolvedScene) => s.elems.filter((e): e is Extract<Elem, { type: 'arrow' }> => e.type === 'arrow')
const clean = (scenes: ResolvedScene[]) => { const r = checkAll(scenes, 30); assert.equal(r.violations.length, 0, JSON.stringify(r.firstViolation)) }
/** Labels below this are what the single row is abandoned for: three quarters of the preferred 42 px. */
const READABLE = 31.5

const UPI = 'flow: Your app -> NPCI -> Your bank -> Shop\'s bank\n'
const LONG = 'flow: Authentication -> Authorization -> Rate limiting -> Load balancer -> Application server -> Database cluster -> Response caching\n'

test('16:9: a flow that fits in one row stays one row', () => {
  const [s] = layout(UPI), b = nodes(s)
  assert.equal(b.length, 4)
  for (const n of b) assert.ok(Math.abs(n.y - b[0].y) < 0.5, 'all nodes on one line')
  for (let i = 1; i < b.length; i++) assert.ok(b[i].x > b[i - 1].x + b[i - 1].w, 'left to right')
  clean([s])
})

test('9:16: four nodes keep readable labels instead of shrinking to fit one row', () => {
  const [s] = layout('aspect: 9:16\n\n' + UPI)
  assert.ok(labels(s)[0].size >= READABLE, `labels are ${labels(s)[0].size.toFixed(1)} px`)
  clean([s])
})

test('9:16: the flow runs top to bottom, each node below the one before', () => {
  const [s] = layout('aspect: 9:16\n\n' + UPI), b = nodes(s)
  for (let i = 1; i < b.length; i++) assert.ok(b[i].y >= b[i - 1].y + b[i - 1].h, `node ${i} is below node ${i - 1}`)
  for (const n of b) assert.ok(Math.abs(n.x + n.w / 2 - 540) < 1, 'the column is centred')
})

test('16:9: seven long labels, which one row cannot hold, are arranged in rows', () => {
  const [s] = layout(LONG), b = nodes(s)
  assert.equal(b.length, 7)
  assert.ok(new Set(b.map((n) => Math.round(n.y))).size > 1, 'more than one row')
  assert.ok(labels(s)[0].size >= READABLE, `labels are ${labels(s)[0].size.toFixed(1)} px`)
  clean([s])
})

test('every label in a re-arranged flow has the same size', () => {
  for (const src of ['aspect: 9:16\n\n' + UPI, LONG, 'aspect: 1:1\n\n' + LONG]) {
    const sizes = labels(layout(src)[0]).map((l) => l.size)
    for (const z of sizes) assert.ok(Math.abs(z - sizes[0]) < 0.01)
  }
})

test('arrows join consecutive nodes in every arrangement, and never run through a node', () => {
  const near = (p: { x: number; y: number }, b: Box) => p.x >= b.x - 20 && p.x <= b.x + b.w + 20 && p.y >= b.y - 20 && p.y <= b.y + b.h + 20
  for (const src of [UPI, 'aspect: 9:16\n\n' + UPI, LONG, 'aspect: 1:1\n\n' + LONG, 'aspect: 9:16\n\n' + LONG]) {
    const [s] = layout(src), b = nodes(s), a = arrows(s)
    assert.equal(a.length, b.length - 1)
    a.forEach((ar, i) => {
      assert.ok(near(ar.from, b[i]), `arrow ${i + 1} starts at node ${i}`)
      assert.ok(near(ar.to, b[i + 1]), `arrow ${i + 1} ends at node ${i + 1}`)
      assert.ok(Math.hypot(ar.to.x - ar.from.x, ar.to.y - ar.from.y) >= 40, 'long enough to read as an arrow')
      assert.ok(ar.from.x === ar.to.x || ar.from.y === ar.to.y, 'straight: horizontal or vertical')
    })
    clean([s])
  }
})

test('icons: a re-arranged flow keeps each icon inside its node', () => {
  const [s] = layout('aspect: 9:16\n\nflow: @smartphone Your app -> @network NPCI -> @landmark Your bank -> @store Shop\'s bank\n')
  const b = nodes(s), icons = s.elems.filter((e) => /^icon\d+$/.test(e.id))
  assert.equal(icons.length, 4)
  icons.forEach((ic, i) => assert.ok(ic.box.x >= b[i].x && ic.box.y >= b[i].y && ic.box.x + ic.box.w <= b[i].x + b[i].w && ic.box.y + ic.box.h <= b[i].y + b[i].h))
  clean([s])
})

test('zoom after a re-arranged flow: the note is placed clear of the other nodes on every frame', () => {
  for (const target of ['Your app', 'NPCI', 'Your bank', 'Shop\'s bank']) {
    const scenes = layout(`aspect: 9:16\n\n${UPI}\nzoom: ${target}\n  note: The national switch routes every request\n`)
    assert.equal(scenes[1].kind, 'zoom')
    clean(scenes)
  }
  for (const target of ['Authentication', 'Load balancer', 'Response caching']) clean(layout(`${LONG}\nzoom: ${target}\n  note: Checked on every request\n`))
})

test('zoom after a one-row flow still puts the note under the node', () => {
  const scenes = layout(`${UPI}\nzoom: NPCI\n  note: The national switch\n`), z = scenes[1]
  const note = z.elems.find((e) => e.id === 'note')!, node = z.elems.find((e) => e.id === 'node1')!
  assert.ok(note.box.y >= node.box.y + node.box.h, 'note below the node')
  clean(scenes)
})

test('twelve long names, refused when a flow was one row, now fit with every frame clean', () => {
  const src = 'flow: ' + Array.from({ length: 12 }, (_, i) => `VeryLongServiceName${i}`).join(' -> ') + '\n'
  for (const aspect of ['16:9', '9:16']) {
    const [s] = layout(`aspect: ${aspect}\n\n${src}`)
    assert.equal(nodes(s).length, 12)
    assert.ok(labels(s)[0].size >= 22, 'never below the readable minimum')
    clean([s])
  }
})

test('the same script gives the same arrangement every time', () => {
  const a = JSON.stringify(nodes(layout(LONG)[0])), b = JSON.stringify(nodes(layout(LONG)[0]))
  assert.equal(a, b)
})

test('a flow that fits no arrangement is still an error naming its line', () => {
  const src = 'aspect: 9:16\n\nflow: ' + Array.from({ length: 14 }, (_, i) => `An extraordinarily long node label number ${i}`).join(' -> ') + '\n'
  assert.throws(() => layout(src), (e: unknown) => e instanceof LayoutError && /^line 3 \(flow\)/.test(e.message) && /cannot fit/.test(e.message))
})

// ---------- property: whatever the script, a flow either fails with a LayoutError or every frame is clean ----------

test('100 random flows across four frame shapes: an error or zero bad frames, never a broken frame', () => {
  let seed = 20261210
  const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32
  const pick = <T>(xs: T[]): T => xs[Math.floor(rnd() * xs.length)]
  const WORDS = ['App', 'Bank', 'NPCI', 'Load', 'balancer', 'Authentication', 'Zahlungsabwicklung', 'Kontoverifizierung', 'server', 'cache', 'भुगतान', 'बैंक', 'सत्यापन', 'Q', 'Rate', 'limiting', 'Datenbankverbindung']
  let arranged = 0, refused = 0, zoomed = 0
  for (let k = 0; k < 100; k++) {
    const count = 2 + Math.floor(rnd() * 9)
    const names = Array.from({ length: count }, (_, i) => Array.from({ length: 1 + Math.floor(rnd() * 3) }, () => pick(WORDS)).join(' ') + ' ' + i)
    const head = `aspect: ${pick(['16:9', '9:16', '1:1', '2.39:1'])}\n${rnd() < 0.3 ? 'icons: off\n' : ''}${rnd() < 0.3 ? 'composition: centered\n' : ''}\n`
    const flow = `flow: ${names.join(' -> ')}\n${rnd() < 0.5 ? '  title: What one request passes through on its way\n' : ''}`
    const zoom = `\nzoom: ${pick(names)}\n  note: ${pick(['Checked on every request', 'The national switch routes every request to the right bank', 'Fast'])}\n`
    let scenes: ResolvedScene[]
    try { scenes = layout(head + flow) } catch (e) { assert.ok(e instanceof LayoutError, `case ${k}: ${String(e)}\n${head + flow}`); refused++; continue }
    const r = checkAll(scenes, 10)
    assert.equal(r.violations.length, 0, `case ${k}: ${JSON.stringify(r.firstViolation)}\n${head + flow}`)
    assert.ok(labels(scenes[0]).every((l) => l.size >= 22 - 0.01), `case ${k}: label below the minimum`)
    arranged++
    try { scenes = layout(head + flow + zoom) } catch (e) { assert.ok(e instanceof LayoutError, `case ${k} zoom: ${String(e)}`); continue }
    const z = checkAll(scenes, 10)
    assert.equal(z.violations.length, 0, `case ${k} zoom: ${JSON.stringify(z.firstViolation)}\n${head + flow + zoom}`)
    zoomed++
  }
  assert.ok(arranged > 50 && refused > 0 && zoomed > 30, `arranged ${arranged}, refused ${refused}, zoomed ${zoomed}`)
})
