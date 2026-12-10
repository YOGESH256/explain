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
// images the way the CLI does (setLayoutHost + IMAGES), see the regen snippet in docs/process/requests/a.md.
// Refreshed 2026-12-10 (P, docs/process/requests/p.md): dithered soft background; sibling labels in flow and tree share one size. 2026-12-10: languages/order-{en,de,hi} added, no existing entry changed. 2026-12-11: three showcase scripts added (upi-payments, explain-intro, monsoon-hindi). The length estimate now counts cues, so the settled frame of scenes with camera drift (design-pass, last-packet-trailer, upi-payments) is sampled at a different drift position.
// Frame zero is deliberately blank (scene fade); also hash entrances and settled content in EVERY scene.
const goldens: Record<string, { zero: string; visible: string }> = {
  "languages/order-de.explain": {
    "zero": "5929c3d808a20fe4adbbe20cebb4b7a3126d735760a7b1b8debe640a7d3c7fa4",
    "visible": "decc6c2698c91ca7f020da4b8f1eb296e1c12e78071d05138f1066e3c40c868e"
  },
  "languages/order-en.explain": {
    "zero": "5929c3d808a20fe4adbbe20cebb4b7a3126d735760a7b1b8debe640a7d3c7fa4",
    "visible": "5137de9236a3da3de13f8497b0ff740b08d99e8fa4c9a6ab17289ff2a21968e6"
  },
  "languages/order-hi.explain": {
    "zero": "5929c3d808a20fe4adbbe20cebb4b7a3126d735760a7b1b8debe640a7d3c7fa4",
    "visible": "ee189e9fb15fec2b38ce7b8df6677bcbf6acf617c51f25d06b97a2ef176aad82"
  },
  "aspect/light-portrait.explain": {
    "zero": "42367deca487d880f974e7c8fda9a6ca86507d4f65a95aef7260e1f6d4dad907",
    "visible": "a1b930a49a27b648ce941566f5001fd2dc3dc9cb3206b84093c74b305a198df2"
  },
  "blocks-tour.explain": {
    "zero": "5929c3d808a20fe4adbbe20cebb4b7a3126d735760a7b1b8debe640a7d3c7fa4",
    "visible": "b4029459304df86896d8ced8529109cae25d41a00cd91091124905d2450404a3"
  },
  "como-funciona-https.explain": {
    "zero": "5929c3d808a20fe4adbbe20cebb4b7a3126d735760a7b1b8debe640a7d3c7fa4",
    "visible": "9b4e555114fff478fa88ca4ebf09219eede96156ba431e314e529e2fdb96f1dd"
  },
  "continuity.explain": {
    "zero": "5929c3d808a20fe4adbbe20cebb4b7a3126d735760a7b1b8debe640a7d3c7fa4",
    "visible": "3173f6b4c3a4bc519e70cecc715d585e0191a61edccdd63bf95abbf5fecd8107"
  },
  "dns-hindi.explain": {
    "zero": "5929c3d808a20fe4adbbe20cebb4b7a3126d735760a7b1b8debe640a7d3c7fa4",
    "visible": "e25534420e727f40e5d28db530df851fd0290f23f61c110cac2a30b8bc85ecaa"
  },
  "how-dns-works.explain": {
    "zero": "5929c3d808a20fe4adbbe20cebb4b7a3126d735760a7b1b8debe640a7d3c7fa4",
    "visible": "c91a9a77cb052639239ad71dbf8cc13b71ab588f5648318906f658d8e5703717"
  },
  "how-https-works.explain": {
    "zero": "5929c3d808a20fe4adbbe20cebb4b7a3126d735760a7b1b8debe640a7d3c7fa4",
    "visible": "b69fb8bd3a47fd6dad9618dc120ea04e5cd2aa7d282187fba9ebd20f4a6495b4"
  },
  "rest-vs-graphql.explain": {
    "zero": "5929c3d808a20fe4adbbe20cebb4b7a3126d735760a7b1b8debe640a7d3c7fa4",
    "visible": "cff5349afc03f53659f55a53206589d6b346c85cec0d14c57170b80da130d77c"
  },
  "showcase/explain-intro.explain": {
    "zero": "c89ba5a6f505ee98fec075963a5e92345b49cfac1bfc3c21006afe17c963ad27",
    "visible": "43688faa95a8facc18563fc76b1fa3a1ccf5deaf69be68a9c6bd6c04622fa462"
  },
  "showcase/monsoon-hindi.explain": {
    "zero": "f82291cd0428190c31a0254215dfecc1b4997083e02c1825db491023c33ab84f",
    "visible": "a74093f91584c4f3d9d1f3b8080b129a27354063b012f7e65ac7a84968a5b3bf"
  },
  "showcase/upi-payments.explain": {
    "zero": "5929c3d808a20fe4adbbe20cebb4b7a3126d735760a7b1b8debe640a7d3c7fa4",
    "visible": "d4ea678a1adf2ce74f3ad678115bb37560cfb3349c556aa0b243c787d22c5482"
  },
  "showcase/design-pass.explain": {
    "zero": "5929c3d808a20fe4adbbe20cebb4b7a3126d735760a7b1b8debe640a7d3c7fa4",
    "visible": "c15c23cc1da2ed250342f1f13bb3e57353c6c5694f485519951debac3a487192"
  },
  "showcase/last-packet-trailer.explain": {
    "zero": "7ae85c1e16be6ff80716fb66fa8877b81ae37baa2ef4e2abb65d63068dcb5a4b",
    "visible": "49101a63cd6bc1d757a5ff9f6743b358dcc5e974bf8f02a784410b8b37da7e92"
  },
  "showcase/paani-ka-chakra.explain": {
    "zero": "5e475eb21467fc54b05a9ba1f2626b92a5df7f3add07ef47e97c2b31fa9878cb",
    "visible": "1b5e7a6c04f24f48abb4b5c386808eddb9f2bac8c794fa1a39b3d88dc3f51212"
  },
  "showcase/quarterly-update.explain": {
    "zero": "a7a638432d4e6d643f9b2546b3559d4edf25b7d970e0902beb8547631a46673a",
    "visible": "b4a940ac7a7901ab8b2204adb8d0e9da042adb50ce6a81c199c3bf25b74b547e"
  },
  "showcase/the-last-packet.explain": {
    "zero": "5bc6f90689d22130a588e3954b8959118ae0a41bdbc5ef3fc3524a6ab6cca5e5",
    "visible": "61e9be63e0f46db2b921249be9c5fb64a4641068415527a21948549d3c81063e"
  },
  "stress.explain": {
    "zero": "5929c3d808a20fe4adbbe20cebb4b7a3126d735760a7b1b8debe640a7d3c7fa4",
    "visible": "58974ff0cbed9c2d4ac5c48b20d9671e5e017fa117fc90e3f95bafc2d71fbdf3"
  },
  "structures.explain": {
    "zero": "f82291cd0428190c31a0254215dfecc1b4997083e02c1825db491023c33ab84f",
    "visible": "faba2ee41fedb28cfa5dd4e669665592cee6959ba0e5fb1db8af97cf5c4d3b8c"
  },
  "visual-tour.explain": {
    "zero": "59b7df8e706a93c759a75224d0e3d20491203c11b0c935039d32b1039a87677a",
    "visible": "c27f934ef1c47aaaa916e2d4d8fcc24b5077524f9a28f0381d077b81fea99797"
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
