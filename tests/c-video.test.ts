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
    "zero": "397bf26fa2941d8cb8dd525f1d11bb5c5e341c43c92062fdc82bdc2fd53e6db1",
    "visible": "48a54ad7eed56a57dc9253845790facbd74f570c4c6ebd079c534a5173cd86ba"
  },
  "blocks-tour.explain": {
    "zero": "3ef10617edfe100c3ea87c45a193a02fb17e3e7a0cb4eb42f76e10ec4c268331",
    "visible": "273b1f1634c82f9b49ea095571c24cff8ac10d708ba920fc890d4d96c28b06eb"
  },
  "como-funciona-https.explain": {
    "zero": "3ef10617edfe100c3ea87c45a193a02fb17e3e7a0cb4eb42f76e10ec4c268331",
    "visible": "97cde5333d663fc04c1127afc4d04610df8250a584a7a3c280ee2274fd728553"
  },
  "continuity.explain": {
    "zero": "3ef10617edfe100c3ea87c45a193a02fb17e3e7a0cb4eb42f76e10ec4c268331",
    "visible": "468bbe35004ddab97feee822401e539e71fdd0e71af6cd24efff673c81a3578f"
  },
  "dns-hindi.explain": {
    "zero": "3ef10617edfe100c3ea87c45a193a02fb17e3e7a0cb4eb42f76e10ec4c268331",
    "visible": "c291b70c06d479726bf99cf3de2ae6cc142a3c8848b9bb91264102d7558b5a13"
  },
  "how-dns-works.explain": {
    "zero": "3ef10617edfe100c3ea87c45a193a02fb17e3e7a0cb4eb42f76e10ec4c268331",
    "visible": "2fe85a01fa939260953871d696a445955953a35cb163928f738dbc1def3102ac"
  },
  "how-https-works.explain": {
    "zero": "3ef10617edfe100c3ea87c45a193a02fb17e3e7a0cb4eb42f76e10ec4c268331",
    "visible": "1a8f7769802565683a0c4e2a4f0ed7046061592c1535d0d967660f83bbb0f353"
  },
  "rest-vs-graphql.explain": {
    "zero": "3ef10617edfe100c3ea87c45a193a02fb17e3e7a0cb4eb42f76e10ec4c268331",
    "visible": "51a0beb819c909dda272147ada8f9f36438f58a74a4e5b1eadca2454ce484b93"
  },
  "showcase/design-pass.explain": {
    "zero": "3ef10617edfe100c3ea87c45a193a02fb17e3e7a0cb4eb42f76e10ec4c268331",
    "visible": "45fa96ff880fefb315a4f1dcdd263fc6d154ec7cc020d3c52d35a29c9001d259"
  },
  "showcase/last-packet-trailer.explain": {
    "zero": "df99d008271b1f0c985f31e9a89d46235c86c467f7f25f78bbbf755f576abe6b",
    "visible": "26a9769edd301e647fc714d85ddef91d665b9f5c8e6e673f91f6d0ce3d20a723"
  },
  "showcase/paani-ka-chakra.explain": {
    "zero": "bad418caa9820b84a7c7554bb5a17794c5d56df4c680409190629e84ead4108a",
    "visible": "274a7a5ec9950b08c6baa8def268465ebcb23473c7775b37bd1ddf037c4c0a03"
  },
  "showcase/quarterly-update.explain": {
    "zero": "38cf0e581c44d17bccc3e502bba3507b52246f3379812c6b8a04c7dc48cfd096",
    "visible": "b051297a2991bfcca6a81540a06bede582e15a2d4e8b11e8e0cc96527b830cff"
  },
  "showcase/the-last-packet.explain": {
    "zero": "a3286df893e6f0f61eb580ba0868f7a7e4892341d40f17223e49c9adcbc2f3ce",
    "visible": "495bb85520d4859c676f45df5f9d6154165fd6e575221ff21dd957f7be042513"
  },
  "stress.explain": {
    "zero": "3ef10617edfe100c3ea87c45a193a02fb17e3e7a0cb4eb42f76e10ec4c268331",
    "visible": "9617b4c6b6170077ed2a42028af1bfde85e4faed1915294f8c50f8518c51d028"
  },
  "structures.explain": {
    "zero": "d4c80561156fa1e7015887b9f9fed9610dd88d0b7ba949e39af9b90137adbf12",
    "visible": "26d00f0845ada7174105abf4cc4591fb2d6db7ed8dc2a69799d16577b8653928"
  },
  "visual-tour.explain": {
    "zero": "d2ed9123a3527ffbceb0dfa14edf07c1c82df04842950950cd3224b30221a059",
    "visible": "dfd43935c2d1be6db130ef1dede9807bc8d1bc804082094139c8fad551c14e8f"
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
