import { test } from 'node:test'
import assert from 'node:assert/strict'
import { access } from 'node:fs/promises'
import { Canvas } from 'skia-canvas'
import { parseDocument, DslError } from '../src/core/dsl.js'
import { layoutAll } from '../src/core/layout.js'
import { skiaMeasurer } from '../src/core/measure-node.js'
import { checkAll } from '../src/core/verify.js'
import { cameraAt, drawScene } from '../src/core/draw.js'
import { musicBed, sfxFile } from '../src/tts/sound.js'
import { print } from '../src/core/print.js'

const solve = (src: string) => { const d = parseDocument(src); return { d, scenes: layoutAll(d.scenes, skiaMeasurer, d.meta) } }

test('cinematic headers parse, print and validate', () => {
  const src = 'aspect: 2.39:1\ncamera: push\nlook: film\nfocus: blur\nmusic: tense\nsfx: off\nvoices: A=kokoro:af_heart, B=kokoro:am_michael\ntitle: x\n'
  const d = parseDocument(src)
  assert.equal(d.meta.aspect, '2.39:1'); assert.equal(d.meta.camera, 'push'); assert.equal(d.meta.look, 'film'); assert.equal(d.meta.focus, 'blur')
  assert.equal(d.meta.music, 'tense'); assert.equal(d.meta.sfx, false); assert.deepEqual(d.meta.voices, { A: 'kokoro:af_heart', B: 'kokoro:am_michael' })
  assert.deepEqual(parseDocument(print(d)).meta, d.meta)
  assert.throws(() => parseDocument('camera: shake\ntitle: x\n'), DslError)
  assert.throws(() => parseDocument('music: jazz\ntitle: x\n'), DslError)
})

test('camera push drifts the scale over the scene, keeps the centre, never breaks containment', () => {
  const { scenes } = solve('camera: push\nlist: L\n  - one\n  - two\n')
  const [s] = scenes
  assert.deepEqual(s.drift, { from: 1, to: 1.035 })
  const c0 = cameraAt(s, 0), c1 = cameraAt(s, s.dur)
  assert.equal(c0.scale, 1); assert.ok(Math.abs(c1.scale - 1.035) < 1e-9); assert.equal(c0.x, c1.x); assert.equal(c0.y, c1.y)
  assert.equal(checkAll(scenes, 30).violations.length, 0)
  const z = solve('camera: push\nflow: A -> B\nzoom: A\n').scenes[1]
  assert.equal(z.drift, undefined, 'zoom scenes keep their own camera')
})

test('widescreen frame is 1920x804 and everything stays inside it', () => {
  const { scenes } = solve('aspect: 2.39:1\ngrid: G\n  - a | 1\n  - b | 2\n  - c | 3\n  - d | 4\nchart: bar\n  - x | 1\n  - y | 3\n')
  for (const s of scenes) { assert.deepEqual(s.size, { w: 1920, h: 804 }); for (const e of s.elems) if (e.solid) assert.ok(e.box.y + e.box.h <= 804 && e.box.y >= 0, `${e.id} inside 804px`) }
  assert.equal(checkAll(scenes, 30).violations.length, 0)
})

test('slate, reveal and dialogue lay out with zero violations; reveal is a typewriter with a span', () => {
  const { d, scenes } = solve('voices: A=kokoro:af_heart\nslate: INT. LAB — NIGHT\n  sub: two hours later\nreveal: SOLD OUT\n  sub: what the other cart saw\ndialogue: T\n  - A: Lock row 1.\n  - B: Waiting.\n  - A: Done.\n')
  assert.equal(checkAll(scenes, 30).violations.length, 0)
  const slate = scenes[0].elems.find((e) => e.id === 'slate')!; assert.equal(slate.type === 'text' && slate.lines[0], 'INT. LAB — NIGHT')
  const rv = scenes[1].elems.find((e) => e.id === 'reveal')!; assert.ok(rv.type === 'text' && rv.span! > 0 && rv.span! < scenes[1].dur)
  const dl = d.scenes[2] as any
  assert.deepEqual(dl.segments.map((x: any) => [x.item, x.voice]), [[0, 'kokoro:af_heart'], [1, undefined], [2, 'kokoro:af_heart']])
  const bubbles = scenes[2].elems.filter((e) => e.id.startsWith('dbubble'))
  assert.equal(bubbles.length, 3); assert.ok(bubbles[0].box.x < bubbles[1].box.x, 'speakers alternate sides')
  assert.throws(() => parseDocument('dialogue: T\n  - no colon here\n  - B: ok\n'), DslError)
  // typewriter: a frame mid-span differs from the settled frame, and both are non-blank
  const c = new Canvas(1920, 1080), ctx = c.getContext('2d')
  drawScene(ctx, scenes[1], rv.span! / 2, 1); const mid = Buffer.from(ctx.getImageData(0, 0, 1920, 1080).data)
  drawScene(ctx, scenes[1], scenes[1].dur, 1); const end = Buffer.from(ctx.getImageData(0, 0, 1920, 1080).data)
  assert.notEqual(Buffer.compare(mid, end), 0)
})

test('countdown: box fits the widest value, the count spans the scene, film look paints differently', () => {
  const { scenes } = solve('look: film\nnumber: 0 seconds\n  from: 1000\n  over: scene\n')
  const [s] = scenes, n = s.elems.find((e) => e.type === 'number')!
  assert.ok(n.type === 'number' && n.from === 1000 && n.span! > 2 && n.box.w > 300)
  const c = new Canvas(1920, 1080), ctx = c.getContext('2d')
  drawScene(ctx, s, 0.2, 1); const a = Buffer.from(ctx.getImageData(0, 0, 1920, 1080).data)
  drawScene(ctx, { ...s, look: undefined }, 0.2, 1); const b = Buffer.from(ctx.getImageData(0, 0, 1920, 1080).data)
  assert.notEqual(Buffer.compare(a, b), 0, 'film look changes pixels')
})

test('sound: music beds and effects are synthesized once and cached', async () => {
  const bed = await musicBed('calm', 7); await access(bed); assert.match(bed, /bed-calm-12\.wav$/)
  for (const k of ['whoosh', 'hit', 'tick'] as const) await access(await sfxFile(k))
  const { scenes } = solve('beat: Go\nflow: A -> B\n  transition: pan\n')
  assert.deepEqual(scenes[0].sfx, [{ at: 0.05, kind: 'hit' }])
})
