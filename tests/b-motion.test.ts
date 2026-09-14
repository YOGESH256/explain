import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, writeFile, readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import { build } from 'esbuild'
import { Canvas } from 'skia-canvas'
import { parse, parseDocument } from '../src/core/dsl.js'
import { layoutAll } from '../src/core/layout.js'
import { skiaMeasurer } from '../src/core/measure-node.js'
import { W, H, THEME, type ResolvedScene, type RectElem } from '../src/core/types.js'
import { drawScene, drawMotion, motionAt, type MotionItem, type MotionPath } from '../src/core/draw.js'
import { checkAll, checkFrame, checkMotion, certifyMotion, planSceneMorph, type SharedIdentity } from '../src/core/verify.js'

const rect = (id: string, x: number, y = 100, w = 100, h = 100): RectElem => ({ type: 'rect', id, box: { x, y, w, h }, enter: 0, solid: true, radius: 12, fill: THEME.node, stroke: THEME.accent })
const scene = (...elems: RectElem[]): ResolvedScene => ({ kind: 'flow', dur: 2, elems })
const identity = (id: string): SharedIdentity => ({ id, pairs: [{ from: id, to: id }] })
const item = (elem: RectElem): MotionItem => ({ key: elem.id, identity: elem.id, elem, opacity: 1, pinned: true, paintScale: 1 })
const trajectory = (a: RectElem[], b: RectElem[], duration = 1): MotionPath => ({
  duration, size: { w: W, h: H }, background: THEME.bg,
  keyframes: [{ at: 0, items: a.map(item) }, { at: duration, items: b.map(item) }],
})

export function morphExample() {
  const scenes = layoutAll(parse(`flow: Client -> Resolver -> Authority
  title: A shared resolver

zoom: Resolver
  note: Answers are cached here

flow: Client -> Resolver -> Cache -> Authority
  title: Keep the resolver, add a cache`), skiaMeasurer)
  const selected = scenes[2].elems.find(e => e.id === 'node1')!
  if (selected.type === 'rect') selected.fill = THEME.accentSoft
  const shared: SharedIdentity[] = [{ id: 'dns.resolver', pairs: [{ from: 'node1', to: 'node1' }, { from: 'label1', to: 'label1' }] }]
  return [planSceneMorph(scenes[0], scenes[1], shared), planSceneMorph(scenes[1], scenes[2], shared)]
}

test('flow → zoom → highlighted flow preserves resolver identity and verifies at 60 fps', async () => {
  const plans = morphExample()
  for (const plan of plans) {
    const report = checkMotion(plan, 60)
    assert.equal(plan.mode, 'simultaneous')
    assert.equal(report.ok, true, JSON.stringify(report))
    assert.ok(report.frames >= 91)
    assert.equal(certifyMotion(plan).ok, true)
    for (let f = 0; f <= 90; f++) {
      const shared = motionAt(plan, f / 60).filter(i => i.identity === 'dns.resolver')
      assert.deepEqual(shared.map(i => i.key), ['shared:dns.resolver:0', 'shared:dns.resolver:1'])
      assert.ok(shared.every(i => i.opacity === 1))
    }
    const canvas = new Canvas(W, H)
    canvas.gpu = false
    drawMotion(canvas.getContext('2d'), plan, 0.75)
    const pixels = await canvas.toBuffer('raw')
    assert.ok(pixels.some((value, i) => i % 4 === 0 && value !== 15), 'morph must draw visible content')
    assert.deepEqual(JSON.parse(JSON.stringify(report)), report)
  }
  const outgoing = motionAt(plans[0], plans[0].duration).find(i => i.key === 'shared:dns.resolver:0')!
  const incoming = motionAt(plans[1], 0).find(i => i.key === outgoing.key)!
  assert.deepEqual(outgoing.elem.box, incoming.elem.box, 'the scene boundary must not jump')

  // Browser bundling is a regression check against accidental Node imports in draw.ts.
  const bundled = await build({ stdin: { contents: `import {drawMotion} from './src/core/draw.ts'; globalThis.drawExplainMotion = drawMotion;`, resolveDir: process.cwd() }, bundle: true, platform: 'browser', format: 'iife', write: false })
  const output = process.env.EXPLAIN_MORPH_OUT
  if (output) {
    await mkdir(output, { recursive: true })
    await writeFile(path.join(output, 'motion.json'), JSON.stringify({ plans, reports: plans.map(p => checkMotion(p, 60)), certificates: plans.map(p => certifyMotion(p)) }, null, 2))
    await writeFile(path.join(output, 'index.html'), `<!doctype html><meta charset="utf-8"><title>Shared resolver morph</title>
<style>body{background:#0f1117;color:#e8eaf0;font:18px system-ui;max-width:1100px;margin:32px auto}canvas{width:100%;border:1px solid #2a2f3f}input{width:80%}button{padding:8px 16px}</style>
<h1>One resolver, three scenes</h1><p>Flow → zoom → flow with a highlighted resolver. Verified at 60 fps; every segment has an ordering certificate.</p>
<canvas id="canvas" width="1920" height="1080"></canvas><button id="play">Replay</button><input id="scrub" type="range" min="0" max="3" step="0.0166666666667" value="0"><p id="status"></p>
<script>${bundled.outputFiles[0].text}</script><script>
const plans=${JSON.stringify(plans).replace(/</g, '\\u003c')};const ctx=document.querySelector('#canvas').getContext('2d'),scrub=document.querySelector('#scrub'),status=document.querySelector('#status');let started=performance.now(),playing=true;
function show(t){const index=t<1.5?0:1;drawExplainMotion(ctx,plans[index],Math.min(1.5,t-index*1.5));status.textContent=(index?'Zoom → highlighted flow':'Flow → zoom')+' · '+t.toFixed(2)+' s';scrub.value=t;}
scrub.oninput=()=>{playing=false;show(Number(scrub.value))};document.querySelector('#play').onclick=()=>{started=performance.now();playing=true};function tick(now){if(playing){const t=Math.min(3,Math.floor((now-started)/1000*60)/60);show(t);if(t===3)playing=false;}requestAnimationFrame(tick)}requestAnimationFrame(tick);
</script>`)
  }
})

test('collision reports first sampled event and chooses a certified visible sequence', () => {
  const a = scene(rect('a', 100), rect('b', 350, 350)), b = scene(rect('a', 600), rect('b', 350, 50))
  const original = JSON.stringify([a, b])
  const plan = planSceneMorph(a, b, [identity('a'), identity('b')])
  assert.equal(plan.mode, 'sequenced')
  assert.match(plan.rejected!.report.firstViolation!.msgs.join(' '), /overlaps/)
  assert.ok(plan.rejected!.report.violations.every(v => v.t >= plan.rejected!.report.firstViolation!.t))
  assert.equal(checkMotion(plan, 60).ok, true)
  assert.equal(certifyMotion(plan).ok, true)
  assert.equal(JSON.stringify([a, b]), original, 'planning must not mutate solved layouts')
  assert.ok(plan.keyframes.every(f => f.items.filter(i => i.key.startsWith('shared:')).every(i => i.opacity === 1)))
})

test('a swap blocks both visible first moves and safely falls back to hidden sequencing', () => {
  const plan = planSceneMorph(scene(rect('a', 100), rect('b', 500)), scene(rect('a', 500), rect('b', 100)), [identity('a'), identity('b')])
  assert.equal(plan.mode, 'fade-sequenced')
  assert.equal(checkMotion(plan, 60).ok, true)
  assert.equal(certifyMotion(plan).ok, true)
  assert.ok(plan.rejected!.report.firstViolation)
  let hiddenMoves = 0
  for (let k = 1; k < plan.keyframes.length; k++) {
    const a = plan.keyframes[k - 1], b = plan.keyframes[k]
    for (let i = 0; i < a.items.length; i++) if (a.items[i].elem.box.x !== b.items[i].elem.box.x) {
      hiddenMoves++
      assert.equal(a.items[i].opacity, 0); assert.equal(b.items[i].opacity, 0)
    }
  }
  assert.equal(hiddenMoves, 2)
})

test('sampling alone misses an intervening swap, while the ordering certificate rejects it', () => {
  const raw = trajectory([rect('a', 100), rect('b', 500)], [rect('a', 500), rect('b', 100)])
  assert.equal(checkMotion(raw, 1).ok, true)
  assert.equal(checkMotion(raw, 60).ok, false)
  assert.equal(certifyMotion(raw).ok, false)
  const plan = planSceneMorph(scene(rect('a', 100), rect('b', 500)), scene(rect('a', 500), rect('b', 100)), [identity('a'), identity('b')], { fps: 1 })
  assert.equal(plan.mode, 'fade-sequenced')
  assert.equal(plan.rejected!.report.ok, true, 'planner must also require the certificate')
})

test('ordering lemma covers changing box sizes, common easing, and adjacent segments', () => {
  for (let seed = 1; seed <= 25; seed++) {
    const raw = trajectory(
      [rect('a', 10, 50, 20 + seed, 40), rect('b', 100 + seed, 60, 20, 60)],
      [rect('a', 250, 300, 40 + seed, 100), rect('b', 400 + seed, 320, 30, 20)],
    )
    assert.equal(certifyMotion(raw, 20).ok, true)
    assert.equal(checkMotion(raw, 60).ok, true)
    for (const t of [0.001, 0.17, 0.61, 0.999]) {
      const [a, b] = motionAt(raw, 1 - (1 - t) ** 3)
      assert.ok(a.elem.box.x + a.elem.box.w + 20 <= b.elem.box.x)
    }
    const midpoint = { at: 0.5, items: motionAt(raw, 0.5) }
    raw.keyframes.splice(1, 0, midpoint)
    assert.equal(certifyMotion(raw, 20).ok, true)
  }
})

test('different separating axes and independent easing are excluded by the lemma', () => {
  const axisChange = trajectory([rect('a', 100), rect('b', 250)], [rect('a', 100), rect('b', 100, 250)])
  // Both endpoint layouts are disjoint; halfway the diagonal boxes overlap.
  assert.equal(checkMotion(axisChange, 60).ok, false)
  assert.equal(certifyMotion(axisChange).ok, false)
  const ordered = trajectory([rect('a', 100), rect('b', 300)], [rect('a', 1100), rect('b', 1300)])
  assert.equal(certifyMotion(ordered).ok, true)
  const independentlyEasedA = motionAt(ordered, 0.2)[0].elem.box
  const independentlyEasedB = motionAt(ordered, 0)[1].elem.box
  assert.equal(independentlyEasedA.x, independentlyEasedB.x, 'different progress parameters can put both at x=300')
})

test('oracle rejects malformed geometry, mappings, camera scales, times, and endpoint collisions', () => {
  const valid = scene(rect('a', 100)), duplicate = scene(rect('a', 100), rect('a', 500))
  assert.match(checkFrame(duplicate, 1).join(' '), /duplicate/)
  const invalid = scene(rect('bad', NaN))
  assert.equal(checkAll([invalid], 60).ok, false)
  assert.throws(() => checkAll([valid], 0), /fps/)
  assert.throws(() => planSceneMorph(valid, valid, [identity('missing')]), /mapping/)
  assert.throws(() => planSceneMorph(valid, valid, [identity('a'), identity('a')]), /unique/)
  assert.throws(() => planSceneMorph(valid, scene(rect('a', 100), rect('b', 120)), [identity('a')]), /endpoint/)
  assert.throws(() => planSceneMorph(valid, valid, [identity('a')], { duration: 0 }), /duration/)
  const [flow] = layoutAll(parse('flow: A -> B'), skiaMeasurer)
  assert.throws(() => planSceneMorph(flow, flow, [{ id: 'label-only', pairs: [{ from: 'label0', to: 'label0' }] }]), /containing solid owner/)
  const cam = { x: 0, y: 0, scale: 0 }
  assert.match(checkFrame({ ...valid, camera: { from: cam, to: cam, t0: 0, t1: 1 } }, 0.5).join(' '), /camera/)
  const raw = trajectory([rect('a', 100)], [rect('a', 500)])
  raw.keyframes[1].items[0].opacity = NaN
  assert.equal(checkMotion(raw).ok, false); assert.equal(certifyMotion(raw).ok, false)
  raw.keyframes[1].items[0].opacity = 1
  raw.keyframes[1].at = 0
  assert.equal(checkMotion(raw).ok, false)
})

const BG = [1, 3, 5].map((i) => parseInt(THEME.bg.slice(i, i + 2), 16)) // scene background, whatever the palette is today
test('arrow self-reveal paint stays inside the full envelope used by the oracle', async () => {
  const arrow: ResolvedScene = { kind: 'flow', dur: 2, elems: [{ type: 'arrow', id: 'arrow', box: { x: 200, y: 200, w: 200, h: 28 }, from: { x: 200, y: 214 }, to: { x: 400, y: 214 }, enter: 0, solid: true, color: '#ffffff' }] }
  const canvas = new Canvas(W, H)
  canvas.gpu = false
  drawScene(canvas.getContext('2d'), arrow, 0.001, 1)
  const raw = await canvas.toBuffer('raw')
  for (let y = 190; y < 238; y++) for (let x = 170; x < 430; x++) if (x < 200 || x >= 400 || y < 200 || y >= 228) {
    const offset = (y * W + x) * 4
    assert.deepEqual([...raw.subarray(offset, offset + 3)], BG)
  }
  assert.equal(checkFrame(arrow, 0.001).length, 0)
})

test('every current example has zero violations at 60 fps', async () => {
  for (const file of (await readdir('examples', { recursive: true })).filter(f => f.endsWith('.explain'))) {
    const doc = parseDocument(await readFile(`examples/${file}`, 'utf8'))
    const report = checkAll(layoutAll(doc.scenes, skiaMeasurer, doc.meta), 60)
    assert.equal(report.ok, true, `${file}: ${JSON.stringify(report.firstViolation)}`)
  }
})
