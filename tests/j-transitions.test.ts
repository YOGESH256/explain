import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile, mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { parseDocument, DslError } from '../src/core/dsl.js'
import { layoutAll, setLayoutHost } from '../src/core/layout.js'
import { skiaMeasurer } from '../src/core/measure-node.js'
import { iconDataUri } from '../src/core/icons-node.js'
import { planTransitions, identitiesBetween, planPan } from '../src/core/transitions.js'
import { timeline, totalDuration, locate } from '../src/core/timeline.js'
import { checkMotion, certifyMotion, type MotionPlan } from '../src/core/verify.js'
import { motionAt, drawMotion } from '../src/core/draw.js'
import { cues } from '../src/tts/cues.js'
import { print } from '../src/core/print.js'
import { Canvas } from 'skia-canvas'

const compile = (src: string) => { setLayoutHost({ icons: iconDataUri }); const d = parseDocument(src); const scenes = layoutAll(d.scenes, skiaMeasurer, d.meta); return { d, scenes, warnings: planTransitions(scenes, d.meta, d.scenes.map((s) => s.transition)) } }

test('DSL: transition property, transitions header, beat block, pauses', () => {
  const d = parseDocument('transitions: morph\ntitle: a\nbeat: Boom\n  transition: pan 0.5\n  say: One ... two.\nlist: l\n  transition: cut\n  - x\n')
  assert.equal(d.meta.transitions, 'morph')
  assert.deepEqual(d.scenes[1].transition, { kind: 'pan', duration: 0.5 }); assert.equal(d.scenes[1].kind, 'beat')
  assert.deepEqual(d.scenes[1].segments?.map((s) => [s.text, s.pauseBefore]), [['One.', undefined], ['two.', 0.7]])
  assert.deepEqual(d.scenes[2].transition, { kind: 'cut', duration: undefined })
  assert.throws(() => parseDocument('title: a\n  transition: wipe\n'), DslError)
  const re = parseDocument(print(d)); assert.deepEqual(re.scenes.map((s) => s.transition), d.scenes.map((s) => s.transition))
  assert.match(print(d), /say: One \.\.\. two\./)
})

test('identities: same node text across flows, with owner box and icon; nothing across unrelated scenes', () => {
  const { scenes } = compile('flow: Browser -> Server\nflow: Server -> Database\nlist: x\n  - Server\n')
  const ids = identitiesBetween(scenes[0], scenes[1])
  assert.equal(ids.length, 1); assert.equal(ids[0].id, 'flow:server')
  assert.deepEqual(ids[0].pairs, [{ from: 'node1', to: 'node0' }, { from: 'label1', to: 'label0' }, { from: 'icon1', to: 'icon0' }])
  assert.equal(identitiesBetween(scenes[1], scenes[2]).length, 0, 'flow label vs list item differ in alignment: no morph')
})

test('morph: certified plan, shared elements pre-entered in the target, arrivals invisible during the plan', () => {
  const { scenes, warnings } = compile('flow: A -> B -> C\nflow: A -> B -> X -> C\n  transition: morph\n  - X :: new one\n')
  assert.equal(warnings.length, 0)
  const tr = scenes[0].transition!; assert.equal(tr.kind, 'morph'); assert.equal(tr.mode, 'simultaneous')
  const plan = tr.plan as MotionPlan
  assert.equal(checkMotion(plan, 60).ok, true); assert.equal(certifyMotion(plan).ok, true)
  for (const kf of plan.keyframes) for (const it of kf.items) if (it.key.startsWith('in:')) assert.equal(it.opacity, 0)
  const to = scenes[1]
  assert.equal(to.elems.find((e) => e.id === 'node0')!.enter, -1, 'shared A already visible')
  assert.ok(to.elems.find((e) => e.id === 'node2')!.enter >= 0, 'new X enters on its own cue')
  // no jump at the boundary: the plan's end equals the target's screen state
  const end = motionAt(plan, plan.duration).find((i) => i.key === 'shared:flow:a:0')!
  assert.deepEqual(end.elem.box, to.elems.find((e) => e.id === 'node0')!.box)
  const c = new Canvas(1920, 1080); c.gpu = false
  drawMotion(c.getContext('2d'), { ...plan, paint: { theme: 'dark', background: 'soft' } }, plan.duration / 2)
})

test('morph without shared text degrades to a cut with a warning; pan always certifies', () => {
  const { scenes, warnings } = compile('title: Hello\nlist: Bye\n  transition: morph\n  - a\nquote: q\n  transition: pan\n')
  assert.equal(scenes[0].transition, undefined); assert.match(warnings[0].message, /no element text is shared/)
  assert.equal(scenes[1].transition!.kind, 'pan')
  const plan = planPan(scenes[1], scenes[2], 0.8); assert.equal(certifyMotion(plan).ok, true); assert.equal(checkMotion(plan, 60).ok, true)
})

test('timeline: transitions add time, fades are suppressed around them, cues and locate use the same clock', () => {
  const { scenes } = compile('title: T\n  say: one\nflow: A -> B\n  transition: pan 1\n  say: two\nflow: B -> A\n  transition: morph 2\n')
  scenes[0].dur = 3; scenes[1].dur = 4; scenes[2].dur = 5
  const tl = timeline(scenes)
  assert.deepEqual(tl.map((e) => [e.start, e.end, e.fadeIn, e.fadeOut]), [[0, 3, true, false], [4, 8, false, false], [10, 15, false, true]])
  assert.equal(totalDuration(scenes), 15)
  assert.equal(locate(scenes, 3.5).kind, 'transition'); assert.equal(locate(scenes, 9).kind, 'transition'); assert.equal(locate(scenes, 12).kind, 'scene')
  const cs = cues(scenes); assert.ok(Math.abs(cs.find((c) => c.scene === 1)!.start - (4 + 0.3)) < 1e-9)
})

test('build writes report.html listing certified transitions', async () => {
  const { execFile } = await import('node:child_process'); const { promisify } = await import('node:util'); const run = promisify(execFile)
  const dir = await mkdtemp(path.join(tmpdir(), 'explain-'))
  await run(path.resolve('node_modules/.bin/tsx'), [path.resolve('src/cli/index.ts'), 'build', 'examples/continuity.explain', '-o', dir, '--no-video', '--no-audio', '--no-web'])
  const html = await readFile(path.join(dir, 'report.html'), 'utf8')
  assert.match(html, /certified/); assert.match(html, /morph 1\.2s/); assert.match(html, /pan 0\.9s/); assert.match(html, /no two solid elements intersect/)
})
test('pan out of a zoomed scene certifies: off-screen elements are clipped away first', () => {
  const { scenes, warnings } = compile('flow: A -> B -> C -> D\nzoom: B\nlist: Next\n  transition: pan\n  - x\n')
  assert.equal(warnings.length, 0, JSON.stringify(warnings))
  assert.equal(scenes[1].transition?.kind, 'pan')
})
