import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile, mkdtemp, stat } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { parse } from '../src/core/dsl.js'
import { layoutAll } from '../src/core/layout.js'
import { skiaMeasurer } from '../src/core/measure-node.js'
import { checkAll } from '../src/core/verify.js'
import { parseVoice, engineFor, macSay, narrate, closeSharedSidecar } from '../src/tts/index.js'
import { chunkText, cues, srt, vtt } from '../src/tts/captions.js'
import { scriptOf, fontStack, langMeasurer, localizeFonts } from '../src/tts/lang.js'
import { sharedSidecar } from '../src/tts/sidecar.js'
import type { ResolvedScene } from '../src/core/types.js'

test('voice registry parses engine:voice and keeps bare names on say', () => {
  assert.deepEqual(parseVoice('Samantha'), { engine: 'say', voice: 'Samantha' })
  assert.deepEqual(parseVoice('say:Daniel'), { engine: 'say', voice: 'Daniel' })
  assert.deepEqual(parseVoice('kokoro:hf_alpha'), { engine: 'kokoro', voice: 'hf_alpha' })
  assert.deepEqual(parseVoice('indic:hi-IN-female'), { engine: 'indic', voice: 'hi-IN-female' })
  assert.throws(() => parseVoice('bogus:x'), /unknown TTS engine/)
  assert.throws(() => engineFor('piper:en_US-amy'), /not implemented/)
  assert.equal(engineFor('kokoro:hf_alpha').name, 'kokoro:hf_alpha')
  assert.equal(engineFor('kokoro:hf_alpha').ext, 'wav')
  assert.equal(macSay('Samantha').name, 'say:Samantha')
  assert.equal(macSay('indic:ta-IN-male').name, 'indic:ta-IN-male')
})

const scenes = (): ResolvedScene[] => [
  { kind: 'title', elems: [], dur: 4, say: 'Hello there. This is scene one.', audio: { file: 'x', dur: 2 } },
  { kind: 'list', elems: [], dur: 5 },
  { kind: 'callout', elems: [], dur: 6, say: 'Scene three has no clip so it spans the scene.' },
]

test('captions: one cue per scene, timed from fade-in to clip end', () => {
  const c = cues(scenes())
  assert.equal(c.length, 2)
  assert.equal(c[0].start, 0.3); assert.equal(c[0].end, 2.3)
  assert.equal(c[1].start, 9.3); assert.equal(c[1].end, 15 - 0.3)
  const s = srt(scenes())
  assert.match(s, /^1\n00:00:00,300 --> 00:00:02,300\nHello there\. This is scene one\.\n/)
  const v = vtt(scenes())
  assert.ok(v.startsWith('WEBVTT\n\n'))
  assert.match(v, /00:00:09\.300 --> 00:00:14\.700\n/)
})

test('captions: long narration splits into cues at sentence ends, Devanagari danda included', () => {
  const hi = 'रिज़ॉल्वर उत्तर cache करता है। इसलिए दोबारा लुकअप तेज़ होता है। ' + 'यह वाक्य लंबा है और इसे अलग cue में जाना चाहिए।'
  const chunks = chunkText(hi)
  assert.ok(chunks.length >= 2, JSON.stringify(chunks))
  assert.ok(chunks.every((c) => c.length <= 120))
  const long = 'word '.repeat(60).trim()
  assert.ok(chunkText(long).length >= 3)
  const c = cues([{ kind: 'title', elems: [], dur: 10, say: hi, audio: { file: 'x', dur: 6 } }])
  assert.equal(c.length, chunks.length)
  assert.ok(Math.abs(c[c.length - 1].end - 6.3) < 1e-9)
  for (let i = 1; i < c.length; i++) assert.ok(c[i].start >= c[i - 1].end - 1e-9)
})

test('script detection and font stacks', () => {
  assert.equal(scriptOf('How DNS works'), 'latin')
  assert.equal(scriptOf('DNS कैसे काम करता है'), 'devanagari')
  assert.equal(scriptOf('டிஎன்எஸ் எப்படி'), 'tamil')
  const sans = '"Helvetica Neue", Helvetica, Arial, sans-serif'
  assert.equal(fontStack(sans, 'plain'), sans)
  const hi = fontStack(sans, 'नाम')
  assert.ok(hi.startsWith('"Helvetica Neue", Helvetica, Arial, "Kohinoor Devanagari"'), hi)
  assert.ok(hi.endsWith(', sans-serif'))
  assert.equal(fontStack(hi, 'नाम'), hi, 'idempotent')
  assert.ok(fontStack('Georgia, serif', 'தமிழ்').includes('Tamil Sangam MN'))
})

test('language-aware measurer measures Devanagari with the named face and bold differs from regular', () => {
  const m = langMeasurer(skiaMeasurer)
  const sans = '"Helvetica Neue", Helvetica, Arial, sans-serif'
  const text = 'डीएनएस कैसे काम करता है'
  const w = m.textWidth(text, sans, 'normal', 100), wb = m.textWidth(text, sans, 'bold', 100)
  assert.ok(w > 500 && w < 2500, String(w))
  assert.ok(wb > w, 'real bold face is wider than regular; a synthesised bold has the same advance')
  assert.equal(m.textWidth('Latin only', sans, 'normal', 100), skiaMeasurer.textWidth('Latin only', sans, 'normal', 100))
})

test('dns-hindi: Devanagari layout with language-aware fonts has zero violations and localized fonts', async () => {
  const src = await readFile('examples/dns-hindi.explain', 'utf8')
  const resolved = localizeFonts(layoutAll(parse(src), langMeasurer(skiaMeasurer)))
  const r = checkAll(resolved, 30)
  assert.equal(r.violations.length, 0, JSON.stringify(r.violations.slice(0, 3)))
  const texts = resolved.flatMap((s) => s.elems).filter((e) => e.type === 'text')
  const hindi = texts.filter((e) => scriptOf(e.lines.join('')) === 'devanagari')
  assert.ok(hindi.length > 10)
  assert.ok(hindi.every((e) => e.font.includes('Kohinoor Devanagari')))
  // Latin-only elements keep the document family untouched.
  for (const e of texts.filter((e) => scriptOf(e.lines.join('')) === 'latin')) assert.ok(!e.font.includes('Kohinoor'))
})

// Real synthesis: only when the Kokoro weights are already cached (offline-safe) or explicitly requested.
const kokoroCached = existsSync(path.join(os.homedir(), '.cache/huggingface/hub/models--hexgrad--Kokoro-82M/snapshots'))
test('sidecar: Kokoro Hindi narration through the JSON protocol', { skip: !(kokoroCached || process.env.EXPLAIN_TTS_TEST) && 'Kokoro weights not cached' }, async () => {
  const sc = sharedSidecar()
  try {
    const p = await sc.ping(); assert.deepEqual(p.engines, ['kokoro', 'indic'])
    const dir = await mkdtemp(path.join(os.tmpdir(), 'explain-tts-'))
    const r = await sc.synth('kokoro', 'hf_alpha', 'रिज़ॉल्वर उत्तर cache करता है।', path.join(dir, 'hi.wav'))
    assert.ok(r.dur > 0.5 && r.dur < 10, String(r.dur)); assert.equal(r.sr, 24000)
    assert.ok((await stat(r.file)).size > 10000)
    await assert.rejects(sc.synth('nope', 'x', 'hi', path.join(dir, 'x.wav')), /unknown engine/)
    // narrate() end to end: durations stretch, captions land next to the audio dir
    const scenes: ResolvedScene[] = [{ kind: 'title', elems: [], dur: 1, say: 'DNS turns a name into an address.' }]
    await narrate(scenes, path.join(dir, 'audio'), engineFor('kokoro:af_heart'))
    assert.ok(scenes[0].audio && scenes[0].dur >= scenes[0].audio.dur + 1.1 - 1e-9)
    assert.ok(existsSync(path.join(dir, 'captions.srt')) && existsSync(path.join(dir, 'captions.vtt')))
  } finally { await closeSharedSidecar() }
})
