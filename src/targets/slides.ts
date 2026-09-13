import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { Canvas } from 'skia-canvas'
import type { ResolvedScene } from '../core/types.js'
import { W, H } from '../core/types.js'
import { drawScene } from '../core/draw.js'

/** One PNG per scene at its final state: the "slides" target. */
export async function renderSlides(scenes: ResolvedScene[], dir: string) {
  await mkdir(dir, { recursive: true })
  const files: string[] = []
  const canvases = new Map<string, Canvas>()
  for (let i = 0; i < scenes.length; i++) {
    const s = scenes[i], { w, h } = s.size ?? { w: W, h: H }, key = `${w}x${h}`
    if (!canvases.has(key)) canvases.set(key, new Canvas(w, h))
    const canvas = canvases.get(key)!, ctx = canvas.getContext('2d')
    ctx.reset()
    drawScene(ctx, s, s.dur, 1)
    const f = path.join(dir, `${String(i + 1).padStart(2, '0')}-${s.kind}.png`)
    await writeFile(f, await canvas.toBuffer('png'))
    files.push(f)
  }
  return files
}

/** Multi-page vector PDF, one page per scene. */
export async function renderPdf(scenes: ResolvedScene[], out: string) {
  const first = scenes[0]?.size ?? { w: W, h: H }
  const canvas = new Canvas(first.w, first.h)
  scenes.forEach((s, i) => {
    const { w, h } = s.size ?? { w: W, h: H }
    const ctx = i === 0 ? canvas.getContext('2d') : canvas.newPage(w, h)
    drawScene(ctx, s, s.dur, 1)
  })
  await writeFile(out, await canvas.toBuffer('pdf'))
}
