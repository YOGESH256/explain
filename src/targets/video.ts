import { spawn, execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { deflate } from 'node:zlib'
import { Canvas } from 'skia-canvas'
import type { ResolvedScene } from '../core/types.js'
import { W, H } from '../core/types.js'
import { drawScene, drawMotion, sceneAlpha, cameraAt, progress, FADE, type MotionPath } from '../core/draw.js'
import { timeline, totalDuration } from '../core/timeline.js'
import { musicBed, sfxFile, type Mood } from '../tts/sound.js'
import { checkFrame } from '../core/verify.js'
const run = promisify(execFile)
const compress = promisify(deflate)
const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let bit = 0; bit < 8; bit++) n = (n >>> 1) ^ ((n & 1) ? 0xedb88320 : 0)
  return n >>> 0
})

function pngChunk(type: string, data: Buffer) {
  const chunk = Buffer.allocUnsafe(data.length + 12)
  chunk.writeUInt32BE(data.length, 0)
  chunk.write(type, 4, 4, 'ascii')
  data.copy(chunk, 8)
  let crc = 0xffffffff
  for (let i = 4; i < chunk.length - 4; i++) crc = (crc >>> 8) ^ crcTable[(crc ^ chunk[i]) & 255]
  chunk.writeUInt32BE((crc ^ 0xffffffff) >>> 0, chunk.length - 4)
  return chunk
}

/** Lossless RGBA PNG with filter 0 and fast deflate; Skia's archival PNG compression dominates video time. */
async function fastPng(raw: Buffer, width: number, height: number) {
  const stride = width * 4, rows = Buffer.allocUnsafe(raw.length + height)
  for (let y = 0; y < height; y++) {
    rows[y * (stride + 1)] = 0
    raw.copy(rows, y * (stride + 1) + 1, y * stride, (y + 1) * stride)
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4)
  header[8] = 8; header[9] = 6 // 8-bit RGBA, non-interlaced
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), pngChunk('IHDR', header),
    pngChunk('IDAT', await compress(rows, { level: 1 })), pngChunk('IEND', Buffer.alloc(0)),
  ])
}

/**
 * RGB frames become BT.709 limited-range YUV and the stream says so. Untagged HD video is converted with the BT.601
 * matrix by ffmpeg and then decoded as BT.709 by players, which shifts every colour.
 */
// setparams stamps the frames themselves: recent ffmpeg takes primaries and transfer from the filter output and ignores
// the encoder-level options when the frames say "unknown"; the options stay for older builds.
export const BT709 = ['-vf', 'scale=out_color_matrix=bt709:out_range=tv,setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=tv',
  '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv']
/**
 * x264 settings. `ultrafast` turns adaptive quantisation off, which flattens a dark gradient into blocky rings.
 * `superfast` with aq-mode 3 (extra bits for dark, smooth areas, which is where the backgrounds live) kept the
 * dithered gradient best of the presets tried. Measured on how-https-works (4035 frames): 45 s against 33 s for
 * `ultrafast` without dither, 15.7 MB against 13.9 MB. `veryfast` is as quick and halves the file, with fainter
 * but visible rings when the levels are stretched.
 */
const X264 = ['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'superfast', '-crf', '18', '-x264-params', 'aq-mode=3']

export interface Report {
  frames: number; seconds: number; violations: { scene: number; t: number; msgs: string[] }[]
  width: number; height: number; elapsedSeconds: number; rasterizedFrames: number
}
export interface VideoOptions {
  preview?: boolean
  /** Bounded concurrent jobs in Skia's native raster worker pool. */
  concurrency?: number
}

function videoSize(scene: ResolvedScene, preview: boolean) {
  const size = scene.size ?? { w: W, h: H }
  const scale = preview ? Math.min(1, 720 / Math.min(size.w, size.h)) : 1
  return { w: preview ? Math.round(size.w * scale / 2) * 2 : size.w, h: preview ? Math.round(size.h * scale / 2) * 2 : size.h }
}

/** A worker owns its canvases until the returned buffer resolves. CPU rasterization is reproducible. */
export function createVideoFrameRenderer(preview = false, format: 'raw' | 'png' = 'raw') {
  const world = new Canvas(W, H)
  world.gpu = false
  const ctx = world.getContext('2d')
  const output = preview ? new Canvas(1280, 720) : world
  output.gpu = false
  return async (scene: ResolvedScene, t: number): Promise<Buffer> => {
    const size = scene.size ?? { w: W, h: H }, smallSize = videoSize(scene, preview)
    if (world.width !== size.w) world.width = size.w
    if (world.height !== size.h) world.height = size.h
    if (output.width !== smallSize.w) output.width = smallSize.w
    if (output.height !== smallSize.h) output.height = smallSize.h
    // Discard Skia's display list; an opaque fill alone retains all previous drawing commands.
    ctx.reset()
    drawScene(ctx, scene, t, sceneAlpha(t, scene.dur, (scene as any).__fadeIn ?? true, !scene.transition))
    if (preview) {
      const small = output.getContext('2d')
      small.reset()
      // Replay the vector display list at output size, retaining the 1920x1080 layout world.
      small.drawCanvas(world, 0, 0, smallSize.w, smallSize.h)
    }
    const raw = await output.toBuffer('raw')
    return format === 'raw' ? raw : fastPng(raw, output.width, output.height)
  }
}

/** Every time-dependent input consumed by drawScene; used only within one immutable scene. */
function frameKey(scene: ResolvedScene, t: number) {
  const focused = scene.elems.find(e => e.focus && t >= e.focus[0] && t < e.focus[1])?.item ?? -1
  return JSON.stringify([sceneAlpha(t, scene.dur, (scene as any).__fadeIn ?? true, !scene.transition), cameraAt(scene, t), focused, scene.elems.map(e => ((e.type === 'number' || e.type === 'text') && e.span ? Math.min(1, Math.max(0, (t - e.enter) / e.span)) : progress(e, t)))])
}

export async function renderVideo(
  scenes: ResolvedScene[], out: string, fps = 30, log = (s: string) => {}, opts: VideoOptions = {},
): Promise<Report> {
  if (!Number.isFinite(fps) || fps <= 0) throw new Error('fps must be finite and positive')
  if (!scenes.length || scenes.some(s => !Number.isFinite(s.dur) || s.dur <= 0 || Math.round(s.dur * fps) < 1))
    throw new Error('video needs scenes with at least one frame and finite positive durations')
  const concurrency = opts.concurrency ?? 4
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 8)
    throw new Error('video concurrency must be an integer from 1 to 8')
  const preview = opts.preview ?? false
  const size = scenes[0].size ?? { w: W, h: H }
  if (![size.w, size.h].every(n => Number.isInteger(n) && n > 0 && n % 2 === 0)
    || scenes.some(s => (s.size?.w ?? W) !== size.w || (s.size?.h ?? H) !== size.h))
    throw new Error('video scenes must share one positive even frame size')
  const { w: width, h: height } = videoSize(scenes[0], preview)
  const workers = Array.from({ length: concurrency }, () => createVideoFrameRenderer(preview, 'png'))
  // Lossless PNG transport. Most frames of a real video are repeats of a cached buffer, and a PNG repeat is a few
  // hundred KB where raw RGBA is 8 MB every time (measured: raw made the same build take 73 s instead of 45 s).
  const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-vcodec', 'png', '-r', String(fps), '-i', '-',
    ...X264, ...BT709, '-movflags', '+faststart', out], { stdio: ['pipe', 'ignore', 'pipe'] })
  let stderr = ''
  ff.stderr.on('data', (d: Buffer) => {
    stderr = (stderr + d.toString().split('\n').filter(l => !/Truncating packet/.test(l)).join('\n')).slice(-8000)
  })
  // Install handlers before the first raster job: spawn failure and EPIPE must reject, not crash.
  const done = new Promise<void>((resolve, reject) => {
    ff.on('close', code => code === 0 ? resolve() : reject(new Error(`ffmpeg exited ${code}: ${stderr.trim()}`)))
    ff.on('error', reject)
  })
  void done.catch(() => {})
  ff.stdin.on('error', () => {})
  const write = (buf: Buffer) => Promise.race([
    new Promise<void>((resolve, reject) => ff.stdin.write(buf, e => e ? reject(e) : resolve())),
    done.then(() => { throw new Error('ffmpeg closed before all frames were written') }),
  ])
  const report: Report = { frames: 0, seconds: 0, violations: [], width, height, elapsedSeconds: 0, rasterizedFrames: 0 }
  const total = scenes.reduce((sum, s) => sum + Math.round(s.dur * fps) + (s.transition ? Math.round(s.transition.duration * fps) : 0), 0)
  const started = performance.now()
  let lastLog = started
  const update = (finished = false) => {
    const now = performance.now()
    if (!finished && now - lastLog < 1000) return
    const elapsed = (now - started) / 1000, rate = report.frames / Math.max(elapsed, 0.001)
    log(`frames ${report.frames}/${total} (${(100 * report.frames / total).toFixed(1)}%) | ${rate.toFixed(1)} frames/s | ETA ${((total - report.frames) / Math.max(rate, 0.001)).toFixed(1)}s${finished ? ' | done' : ''}`)
    lastLog = now
  }
  let pending: Promise<Buffer[]> | undefined
  try {
    const tl = timeline(scenes)
    for (let si = 0; si < scenes.length; si++) {
      const scene = scenes[si], n = Math.round(scene.dur * fps)
      ;(scene as any).__fadeIn = tl[si].fadeIn
      log(`scene ${si + 1}/${scenes.length} ${scene.kind} (${scene.dur.toFixed(1)}s), ${width}x${height}`)
      let cachedKey = '', cached: Promise<Buffer> | undefined
      const batch = (start: number) => {
        const jobs: Promise<Buffer>[] = []
        for (let j = 0; j < Math.min(concurrency, n - start); j++) {
          const t = (start + j) / fps, key = frameKey(scene, t)
          if (key !== cachedKey || !cached) {
            cached = workers[j](scene, t)
            cachedKey = key
            report.rasterizedFrames++
          }
          jobs.push(cached)
        }
        const result = Promise.all(jobs)
        void result.catch(() => {})
        return result
      }
      pending = batch(0)
      for (let start = 0; start < n; start += concurrency) {
        const buffers = await pending!
        // Rasterize the next bounded batch while ffmpeg consumes this one, always in frame order.
        pending = start + concurrency < n ? batch(start + concurrency) : undefined
        for (let j = 0; j < buffers.length; j++) {
          const t = (start + j) / fps, msgs = checkFrame(scene, t)
          if (msgs.length) report.violations.push({ scene: si + 1, t, msgs })
          await write(buffers[j])
          report.frames++
          update()
        }
      }
      report.seconds += scene.dur
      // Transition into the next scene: certified motion frames, drawn by the same painter the checker used.
      const tr = tl[si].transition
      if (tr) {
        const plan = scene.transition!.plan as MotionPath, m = Math.round(tr.scene.transition!.duration * fps)
        for (let f = 0; f < m; f++) {
          const buf = await transitionFrame(plan, f / fps, preview, scenes[si])
          await write(buf); report.frames++; report.rasterizedFrames++; update()
        }
        report.seconds += tr.scene.transition!.duration
      }
    }
    ff.stdin.end()
    await done
    report.elapsedSeconds = (performance.now() - started) / 1000
    update(true)
    return report
  } catch (error) {
    ff.stdin.destroy()
    ff.kill()
    await Promise.allSettled([done, ...(pending ? [pending] : [])])
    throw error
  }
}

/**
 * Mix narration (at scene offsets), an optional music bed ducked under speech, and sound effects (whoosh on pans,
 * hit on beats), then mux into the silent video. All offsets come from the shared timeline.
 */
export async function muxAudio(scenes: ResolvedScene[], silent: string, out: string, opts: { music?: 'none' | Mood; sfx?: boolean } = {}) {
  const tl = timeline(scenes)
  const clips: { file: string; at: number }[] = []
  const cues: { file: string; at: number }[] = []
  for (const e of tl) {
    const s = e.scene
    if (s.audio) clips.push({ file: s.audio.file, at: e.start + FADE })
    if (opts.sfx !== false) {
      for (const c of s.sfx ?? []) cues.push({ file: await sfxFile(c.kind), at: e.start + c.at })
      if (e.transition && s.transition?.kind === 'pan') cues.push({ file: await sfxFile('whoosh'), at: e.transition.start - 0.1 })
    }
  }
  const total = totalDuration(scenes)
  const music = opts.music && opts.music !== 'none' ? await musicBed(opts.music, total) : undefined
  if (!clips.length && !music && !cues.length) { await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', silent, '-c', 'copy', '-movflags', '+faststart', out]); return }

  const inputs: string[] = [], parts: string[] = []
  let n = 1
  const add = (file: string) => { inputs.push('-i', file); return n++ }
  const ms = (t: number) => Math.round(Math.max(0, t) * 1000)
  // narration bus
  const narIdx = clips.map((c) => ({ i: add(c.file), at: c.at }))
  narIdx.forEach(({ i, at }, k) => parts.push(`[${i}:a]aresample=48000,aformat=channel_layouts=stereo,adelay=${ms(at)}|${ms(at)}[n${k}]`))
  const narBus = narIdx.length ? (narIdx.length > 1 ? `${narIdx.map((_, k) => `[n${k}]`).join('')}amix=inputs=${narIdx.length}:normalize=0[nar]` : `[n0]acopy[nar]`) : `anullsrc=r=48000:cl=stereo[nar]`
  parts.push(narBus)
  // music bus, ducked by narration
  const buses = ['[nar]']
  if (music) {
    const mi = add(music)
    parts.push(`[${mi}:a]aformat=channel_layouts=stereo,atrim=0:${total.toFixed(3)},afade=t=out:st=${Math.max(0, total - 2.5).toFixed(3)}:d=2.5,volume=0.5[mus]`)
    parts.push(`[nar]asplit=2[narA][narB]`, `[mus][narB]sidechaincompress=threshold=0.015:ratio=10:attack=40:release=500:makeup=1[musd]`)
    buses[0] = '[narA]'; buses.push('[musd]')
  }
  // sfx bus
  if (cues.length) {
    const sfxIdx = cues.map((c) => ({ i: add(c.file), at: c.at }))
    sfxIdx.forEach(({ i, at }, k) => parts.push(`[${i}:a]aresample=48000,aformat=channel_layouts=stereo,adelay=${ms(at)}|${ms(at)}[s${k}]`))
    parts.push(sfxIdx.length > 1 ? `${sfxIdx.map((_, k) => `[s${k}]`).join('')}amix=inputs=${sfxIdx.length}:normalize=0[sfx]` : `[s0]acopy[sfx]`)
    buses.push('[sfx]')
  }
  parts.push(`${buses.join('')}amix=inputs=${buses.length}:normalize=0,apad,atrim=0:${total.toFixed(3)}[aout]`)
  await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', silent, ...inputs, '-filter_complex', parts.join(';'),
    '-map', '0:v', '-map', '[aout]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-shortest', '-movflags', '+faststart', out])
}

/** One transition frame as PNG, rasterized like scene frames (CPU, the same output size as every scene frame). */
export async function transitionFrame(plan: MotionPath, t: number, preview: boolean, scene: ResolvedScene): Promise<Buffer> {
  const { w, h } = scene.size ?? { w: W, h: H }
  const world = new Canvas(w, h); world.gpu = false
  const ctx = world.getContext('2d')
  drawMotion(ctx, { ...plan, paint: { theme: scene.theme, background: scene.background, palette: scene.palette } }, t)
  let out = world
  if (preview) {
    const size = videoSize(scene, true), small = new Canvas(size.w, size.h); small.gpu = false
    small.getContext('2d').drawCanvas(world, 0, 0, small.width, small.height); out = small
  }
  return fastPng(await out.toBuffer('raw'), out.width, out.height)
}
