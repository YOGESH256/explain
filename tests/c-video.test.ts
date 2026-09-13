import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { readFile, readdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Canvas, loadImage } from 'skia-canvas'
import { parse, parseDocument } from '../src/core/dsl.js'
import { layoutAll, setLayoutHost } from '../src/core/layout.js'
import { iconDataUri } from '../src/core/icons-node.js'
import { texToSvg } from '../src/core/math-node.js'
import { IMAGES } from '../src/core/draw.js'
import { skiaMeasurer } from '../src/core/measure-node.js'
import { W, H, type ResolvedScene } from '../src/core/types.js'
import { drawScene, sceneAlpha, FADE } from '../src/core/draw.js'
import { createVideoFrameRenderer, renderVideo } from '../src/targets/video.js'

const run = promisify(execFile)
const sha = (data: Buffer) => createHash('sha256').update(data).digest('hex')
// Raw RGBA goldens: Skia 3.0.8 CPU, the project's macOS system fonts.
// Refreshed 2026-09-13 by A: ink-aware text boxes, Spanish example, then again for the default soft background,
// icons on flow/grid, and the visual-tour example (image, charts, number). The golden run must resolve icons and
// images the way the CLI does (setLayoutHost + IMAGES), see the regen snippet in docs/requests/a.md.
// Frame zero is deliberately blank (scene fade); also hash entrances and settled content in EVERY scene.
const goldens: Record<string, { zero: string; visible: string }> = {
  "aspect/light-portrait.explain": {
    "zero": "bf79b5ce095b273875975267e9adc6910cadab58ad7891446cec18b3bd0dac40",
    "visible": "9340c122cd92fcdbf6214ce4fd1912e6be70edaab2a16207e83c90d0ad0868ed"
  },
  "blocks-tour.explain": {
    "zero": "00fe8e33ddd4faec5a7295eaf29bd44a12128ca016ee16326f26004c967783e8",
    "visible": "9f5eb069fe2d0c93f38604c86c166c410843bd62b87696cf9a58eb376498424f"
  },
  "como-funciona-https.explain": {
    "zero": "00fe8e33ddd4faec5a7295eaf29bd44a12128ca016ee16326f26004c967783e8",
    "visible": "94ea908b4b25cf85460cb0eb1153e4d3ba578e97ccc9150308c8610e90db591e"
  },
  "continuity.explain": {
    "zero": "00fe8e33ddd4faec5a7295eaf29bd44a12128ca016ee16326f26004c967783e8",
    "visible": "c00fc0f76da49bb5f380c691576fac19c5ad1f6b7f24cd7eac4bb5354457e141"
  },
  "dns-hindi.explain": {
    "zero": "00fe8e33ddd4faec5a7295eaf29bd44a12128ca016ee16326f26004c967783e8",
    "visible": "d659f60a9b275019baf0949750f0ce53fef97cc3be738340d4b775c30a65543f"
  },
  "how-dns-works.explain": {
    "zero": "00fe8e33ddd4faec5a7295eaf29bd44a12128ca016ee16326f26004c967783e8",
    "visible": "af1724c49047a56d50a33324cb1914cac65778ad3e36f5f9965e842001bb1e43"
  },
  "how-https-works.explain": {
    "zero": "00fe8e33ddd4faec5a7295eaf29bd44a12128ca016ee16326f26004c967783e8",
    "visible": "85a851b4c6a475986b12016df08c38a738a50c9b0789aefd03cd9a5958520ae2"
  },
  "rest-vs-graphql.explain": {
    "zero": "00fe8e33ddd4faec5a7295eaf29bd44a12128ca016ee16326f26004c967783e8",
    "visible": "478c4e7919a1f3bbb40d525b37c4836604f0b5d5530867f9d40f3859a52165be"
  },
  "showcase/paani-ka-chakra.explain": {
    "zero": "bad418caa9820b84a7c7554bb5a17794c5d56df4c680409190629e84ead4108a",
    "visible": "d10811e18947b07f5b77b26e693c249c7fa8b71b8cf1c2c26696d91ebf1ed8d5"
  },
  "showcase/quarterly-update.explain": {
    "zero": "38cf0e581c44d17bccc3e502bba3507b52246f3379812c6b8a04c7dc48cfd096",
    "visible": "b3eef619707d2971b1160b6d7f364c7123c4ba9f2c79036557dd1add3fa07078"
  },
  "showcase/the-last-packet.explain": {
    "zero": "a3286df893e6f0f61eb580ba0868f7a7e4892341d40f17223e49c9adcbc2f3ce",
    "visible": "73a5745c39481dd67abf169f1c55d97282df8d61d82dfdebbd4de9231fc3482f"
  },
  "stress.explain": {
    "zero": "00fe8e33ddd4faec5a7295eaf29bd44a12128ca016ee16326f26004c967783e8",
    "visible": "e96e618e9c066f46594e864646ba4e338241a1f9d29f55afe7281545dbb49ecd"
  },
  "structures.explain": {
    "zero": "d4c80561156fa1e7015887b9f9fed9610dd88d0b7ba949e39af9b90137adbf12",
    "visible": "07bf2978e5a6d957cfbe7ab092a89985168bd2eeb0d58ffeb21e252d39321940"
  },
  "visual-tour.explain": {
    "zero": "d0195de25d5cc1941a5bcea6db6810050ab3ef9bebe52d0120bc172bfc089764",
    "visible": "3deaf5cf0aaf749c12f2f8977eba39c23cb4fc1f335aa015c839c537a27adce4"
  }
}

test('deterministic frame-zero and visible-frame hashes for every example', async () => {
  const files = (await readdir('examples', { recursive: true })).filter(f => f.endsWith('.explain')).sort()
  assert.deepEqual(files, Object.keys(goldens).sort(), 'new examples need reviewed C frame goldens')
  const render = createVideoFrameRenderer()
  for (const file of files) {
    const doc = parseDocument(await readFile(`examples/${file}`, 'utf8'))
    // Resolve icons and images exactly like src/cli/compile.ts, otherwise they are absent from the hashed frames.
    const sizes = new Map<string, { w: number; h: number }>()
    for (const sc of doc.scenes) if (sc.kind === 'image') { sc.src = path.resolve('examples', path.dirname(file), sc.src); const im = await loadImage(sc.src); sizes.set(sc.src, { w: im.width, h: im.height }); IMAGES.set(sc.src, im) }
    setLayoutHost({ icons: iconDataUri, imageSize: (s) => sizes.get(s), math: texToSvg })
    const scenes = layoutAll(doc.scenes, skiaMeasurer, doc.meta)
    for (const s of scenes) for (const e of s.elems) if (e.type === 'image' && !IMAGES.has(e.src)) IMAGES.set(e.src, await loadImage(e.src))
    assert.equal(sha(await render(scenes[0], 0)), goldens[file].zero, `${file}: frame zero`)
    const hash = createHash('sha256')
    for (const scene of scenes) {
      for (const t of [0.25, scene.dur - FADE]) hash.update(await render(scene, t))
    }
    assert.equal(hash.digest('hex'), goldens[file].visible, `${file}: entrance/settled frames changed`)
  }
})

test('reused worker is pixel-identical to fresh reference canvases', async () => {
  const scenes = layoutAll(parse('title: First\n\nflow: A -> B\n\nzoom: B\n  note: Cache'), skiaMeasurer)
  const render = createVideoFrameRenderer()
  for (const scene of scenes) for (const t of [0, 0.25, 0.8, 1.5, 0]) {
    const fresh = new Canvas(W, H)
    fresh.gpu = false
    drawScene(fresh.getContext('2d'), scene, t, sceneAlpha(t, scene.dur))
    assert.equal(sha(await render(scene, t)), sha(await fresh.toBuffer('raw')))
  }
})

test('fast PNG transport decodes to the exact reference RGBA pixels', async () => {
  const [scene] = layoutAll(parse('flow: A -> B'), skiaMeasurer)
  for (const preview of [false, true]) {
    const raw = await createVideoFrameRenderer(preview)(scene, 0.8)
    const png = await createVideoFrameRenderer(preview, 'png')(scene, 0.8)
    const decoded = await loadImage(png)
    const canvas = new Canvas(decoded.width, decoded.height)
    canvas.gpu = false
    canvas.getContext('2d').drawImage(decoded, 0, 0)
    assert.equal(sha(await canvas.toBuffer('raw')), sha(raw))
  }
})

test('preview preserves frame order, rounding, timing, and cached holds across pool sizes', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'explain-c-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const scenes: ResolvedScene[] = layoutAll(parse('title: Cache\n\nflow: A -> B'), skiaMeasurer)
  scenes[0].dur = 1.43
  scenes[1].dur = 0.73
  const logs: string[] = []
  const parallel = await renderVideo(scenes, path.join(dir, 'parallel.mp4'), 30, s => logs.push(s), { preview: true, concurrency: 4 })
  await renderVideo(scenes, path.join(dir, 'serial.mp4'), 30, undefined, { preview: true, concurrency: 1 })
  assert.equal(parallel.frames, 65)
  assert.equal(parallel.violations.length, 0)
  assert.ok(parallel.rasterizedFrames < parallel.frames, 'static frames should be reused')
  assert.ok(logs.some(s => /65\/65.*frames\/s.*ETA 0.0s.*done/.test(s)))
  const probe = JSON.parse((await run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,r_frame_rate,nb_frames', '-of', 'json', path.join(dir, 'parallel.mp4')])).stdout).streams[0]
  assert.deepEqual(probe, { width: 1280, height: 720, r_frame_rate: '30/1', nb_frames: '65' })
  const hashes = []
  for (const name of ['parallel', 'serial']) hashes.push((await run('ffmpeg', ['-v', 'error', '-i', path.join(dir, `${name}.mp4`), '-f', 'framemd5', '-'])).stdout)
  assert.equal(hashes[0], hashes[1], 'parallel output must decode to the same ordered frames')
})

test('invalid settings and ffmpeg failures reject cleanly', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'explain-c-errors-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const scenes = layoutAll(parse('title: Failure'), skiaMeasurer)
  scenes[0].dur = 0.1
  await assert.rejects(renderVideo(scenes, path.join(dir, 'bad.mp4'), 0), /fps/)
  await assert.rejects(renderVideo(scenes, path.join(dir, 'bad.mp4'), 30, undefined, { concurrency: 0 }), /concurrency/)
  await assert.rejects(renderVideo([], path.join(dir, 'bad.mp4')), /at least one frame/)
  await assert.rejects(renderVideo(scenes, path.join(dir, 'missing', 'bad.mp4'), 30, undefined, { preview: true }))
})

test('portrait and square videos honor document size, including preview', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'explain-c-aspects-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  for (const [aspect, expected] of [['9:16', [720, 1280]], ['1:1', [720, 720]]] as const) {
    const doc = parseDocument(`theme: light\naspect: ${aspect}\ntitle: Correct frame`)
    const scenes = layoutAll(doc.scenes, skiaMeasurer, doc.meta)
    scenes[0].dur = 0.1
    const output = path.join(dir, `${aspect.replace(':', '-')}.mp4`)
    const report = await renderVideo(scenes, output, 30, undefined, { preview: true })
    assert.deepEqual([report.width, report.height], expected)
    const stream = JSON.parse((await run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,nb_frames', '-of', 'json', output])).stdout).streams[0]
    assert.deepEqual([stream.width, stream.height, stream.nb_frames], [...expected, '3'])
    assert.equal(report.violations.length, 0)
  }
  const a = layoutAll(parse('title: A'), skiaMeasurer)[0]
  await assert.rejects(renderVideo([a, { ...a, size: { w: 1080, h: 1920 } }], path.join(dir, 'mixed.mp4')), /same|share/)
})
