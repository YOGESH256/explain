import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { parseDocument } from '../src/core/dsl.js'
import { layoutAll, setLayoutHost } from '../src/core/layout.js'
import { iconDataUri } from '../src/core/icons-node.js'
import { skiaMeasurer } from '../src/core/measure-node.js'
import type { ResolvedScene } from '../src/core/types.js'
import { createVideoFrameRenderer, renderVideo, transitionFrame } from '../src/targets/video.js'
import { planTransitions } from '../src/core/transitions.js'
import type { MotionPath } from '../src/core/draw.js'

const run = promisify(execFile)
const layout = (src: string): ResolvedScene[] => { const d = parseDocument(src); setLayoutHost({ icons: iconDataUri }); return layoutAll(d.scenes, skiaMeasurer, d.meta) }

/**
 * Width in pixels of the widest flat stretch in a strip of the frame, measured on 8x8 block averages starting at row y0.
 * A banded gradient is flat for hundreds of pixels and then steps; a dithered one changes its local average every
 * block or two, whatever dither pattern produces it.
 */
function widestFlat(px: Buffer, width: number, y0: number, bytes: number): number {
  let best = 1, cur = 1, prev = -1
  for (let bx = 0; bx + 8 <= width; bx += 8) {
    let sum = 0
    for (let y = y0; y < y0 + 8; y++) for (let x = bx; x < bx + 8; x++) { const i = (y * width + x) * bytes; sum += px[i] + px[i + 1] + px[i + 2] }
    if (sum === prev) { if (++cur > best) best = cur } else cur = 1
    prev = sum
  }
  return best * 8
}

// ---------- the default background is a smooth gradient, not rings ----------

for (const [name, header] of [['dark', ''], ['light', 'theme: light\n'], ['paper', 'style: paper\n'], ['dots', 'background: dots\n']] as const)
  test(`background (${name}): no band of identical pixels in the soft gradient`, async () => {
    const [scene] = layout(`${header}title: Hi\n`)
    const { w, h } = scene.size!
    const raw = await createVideoFrameRenderer()(scene, 0)
    // strips clear of the title and of the dots lattice (dots sit at 40 + 80k)
    // undithered, the rings are 170 to 360 px wide
    for (const y of [16, h - 24]) assert.ok(widestFlat(raw, w, y, 4) <= 64, `rows ${y}..${y + 7}: flat for ${widestFlat(raw, w, y, 4)} px`)
  })

test('background: the dithered gradient still follows the palette (centre near bg2, far corner near bg)', async () => {
  const [scene] = layout('title: Hi\n')
  const { w, h } = scene.size!, p = scene.palette!
  const raw = await createVideoFrameRenderer()(scene, 0)
  const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))
  /** mean colour of a 40x40 patch */
  const mean = (x0: number, y0: number) => [0, 1, 2].map((ch) => { let s = 0; for (let y = y0; y < y0 + 40; y++) for (let x = x0; x < x0 + 40; x++) s += raw[(y * w + x) * 4 + ch]; return s / 1600 })
  const corner = mean(0, h - 40), bg = hex(p.bg), bg2 = hex(p.bg2)
  // bottom-left corner is ~0.82 of the way from bg2 to bg
  corner.forEach((v, i) => assert.ok(Math.abs(v - (bg2[i] + (bg[i] - bg2[i]) * 0.82)) < 1.5, `corner channel ${i}: ${v}`))
})

test('background: two renders of the same frame are identical', async () => {
  const [scene] = layout('title: Hi\n')
  const a = await createVideoFrameRenderer()(scene, 0), b = await createVideoFrameRenderer()(scene, 0)
  assert.ok(a.equals(b))
})

// ---------- the encoded video keeps the colours and the gradient ----------

test('video: tagged BT.709, colours survive a BT.709 decode, and the background does not collapse into bands', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'explain-q-')), out = path.join(dir, 'v.mp4')
  try {
    const scenes = layout('chart: bar\n  - A | 10\n  - B | 9\n')
    const [scene] = scenes, { w, h } = scene.size!, fps = 10, frame = 25, t = frame / fps
    await renderVideo(scenes, out, fps)
    const probe = await run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=color_space,color_primaries,color_transfer,color_range', '-of', 'default=nw=1', out])
    assert.match(probe.stdout, /color_space=bt709/); assert.match(probe.stdout, /color_primaries=bt709/); assert.match(probe.stdout, /color_transfer=bt709/); assert.match(probe.stdout, /color_range=tv/)

    // Decode the way an HD player does: BT.709 matrix, limited range.
    const dec = await run('ffmpeg', ['-v', 'error', '-i', out, '-vf', `select=eq(n\\,${frame}),scale=in_color_matrix=bt709:in_range=tv:out_range=pc,format=rgb24`, '-frames:v', '1', '-f', 'rawvideo', '-'], { encoding: 'buffer', maxBuffer: w * h * 3 + 1024 })
    const got = dec.stdout as unknown as Buffer
    assert.equal(got.length, w * h * 3)
    const src = await createVideoFrameRenderer()(scene, t)
    const bar = scene.elems.find((e) => e.id === 'bar0')!.box, x = Math.round(bar.x + bar.w / 2), y = Math.round(bar.y + bar.h / 2)
    const want = [0, 1, 2].map((c) => src[(y * w + x) * 4 + c]), have = [0, 1, 2].map((c) => got[(y * w + x) * 3 + c])
    want.forEach((v, c) => assert.ok(Math.abs(v - have[c]) <= 4, `bar colour: source ${want} decoded ${have}`))

    // bottom strip of the frame is pure background
    const flat = [h - 24, h - 64].map((row) => widestFlat(got, w, row, 3))
    // measured on these strips: 220 to 340 px with the old ultrafast preset, about 100 px with adaptive quantisation
    assert.ok(Math.max(...flat) <= 160, `decoded background is flat for ${flat} px`)
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('video: preview transition frames have the same size as scene frames in portrait and square documents', async () => {
  for (const [aspect, w, h] of [['9:16', 720, 1280], ['1:1', 720, 720], ['16:9', 1280, 720]] as const) {
    const d = parseDocument(`aspect: ${aspect}\nflow: A -> B\n\nflow: A -> B -> C\n  transition: pan\n`)
    setLayoutHost({ icons: iconDataUri })
    const scenes = layoutAll(d.scenes, skiaMeasurer, d.meta)
    planTransitions(scenes, d.meta, d.scenes.map((s) => s.transition))
    const from = scenes.find((s) => s.transition)!
    const png = await transitionFrame(from.transition!.plan as MotionPath, 0.2, true, from)
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [w, h], `${aspect} transition frame`)
    const frame = await createVideoFrameRenderer(true, 'png')(from, 0.5)
    assert.deepEqual([frame.readUInt32BE(16), frame.readUInt32BE(20)], [w, h], `${aspect} scene frame`)
  }
})

// ---------- sibling labels share one size ----------

const sizes = (scene: ResolvedScene, prefix: string) => scene.elems.filter((e) => e.type === 'text' && e.id.startsWith(prefix)).map((e) => (e as { size: number }).size)
const sameSize = (xs: number[], max: number) => { assert.ok(xs.length > 1); for (const s of xs) { assert.ok(Math.abs(s - xs[0]) < 0.01, `sizes differ: ${xs.map((v) => v.toFixed(1))}`); assert.ok(s <= max + 0.01, `size ${s} above preferred ${max}`) } }

test('flow: one long label does not make its siblings huge and itself tiny', () => {
  const [scene] = layout('flow: @server Client -> @database The authoritative nameserver for example dot com -> @cloud Cache -> @globe Web\n')
  sameSize(sizes(scene, 'label'), 42)
})
test('flow: labels of equal length keep the preferred size', () => {
  const [scene] = layout('flow: @server Client -> @cloud Cache -> @globe Web\n')
  const xs = sizes(scene, 'label'); sameSize(xs, 42); assert.ok(xs[0] > 41.9)
})
test('tree: one long label does not make its siblings huge and itself tiny', () => {
  const [scene] = layout('tree:\n  - Root\n    - A\n    - The authoritative nameserver for example dot com\n    - C\n')
  sameSize(sizes(scene, 'tlabel'), 36)
})
