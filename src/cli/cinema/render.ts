import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { writeFile, rm } from 'node:fs/promises'
import path from 'node:path'
import { Canvas, loadImage } from 'skia-canvas'
import { drawFrame, dimensions } from './frame.js'
import { runProcess } from './process.js'
import { BT709 } from '../../targets/video.js'
import type { CinemaProject } from './types.js'

/** Stills become real H.264 frames locally. Scene images are supplied by the asset store. */
export async function renderCinema(project: CinemaProject, images: string[], directory: string, progress: (message: string) => void) {
  const { w, h } = dimensions(project.aspect), fps = 24, canvas = new Canvas(w, h), ctx = canvas.getContext('2d')
  const intermediate = path.join(directory, 'picture.mp4'), output = path.join(directory, 'film.mp4')
  const ffmpeg = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'image2pipe', '-vcodec', 'mjpeg', '-framerate', String(fps), '-i', 'pipe:0', '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', ...BT709, '-movflags', '+faststart', intermediate], { stdio: ['pipe', 'ignore', 'pipe'] })
  let diagnostics = '', processError: Error | undefined, failed = false
  const timer = setTimeout(() => { failed = true; processError = new Error('Film rendering timed out.'); ffmpeg.kill('SIGKILL') }, 600_000)
  ffmpeg.stderr.on('data', (chunk: Buffer) => { diagnostics = (diagnostics + chunk.toString()).slice(-3000) })
  ffmpeg.stdin.on('error', (e) => { failed = true; processError = e })
  const finished = new Promise<void>((resolve, reject) => {
    ffmpeg.on('error', (e) => { failed = true; processError = e; clearTimeout(timer); reject(e) })
    ffmpeg.on('close', (code) => { clearTimeout(timer); code === 0 ? resolve() : reject(processError ?? new Error(`Video encoding failed: ${diagnostics}`)) })
  })
  // Attach immediately; image loading may still be pending when a missing ffmpeg rejects.
  void finished.catch(() => {})
  try {
    for (let s = 0; s < project.shots.length; s++) {
      const shot = project.shots[s], image = await loadImage(images[s]), count = shot.duration * fps
      for (let f = 0; f < count; f++) {
        if (failed) throw processError ?? new Error('Video encoder stopped.')
        if (f % fps === 0) progress(`Rendering shot ${s + 1}/${project.shots.length} · ${Math.round(f / count * 100)}%`)
        drawFrame(ctx as unknown as CanvasRenderingContext2D, image as unknown as CanvasImageSource, image.width, image.height, w, h, shot.motion, project.look, f / (count - 1))
        const frame = await canvas.toBuffer('jpeg', { quality: .92 })
        if (!ffmpeg.stdin.write(frame)) await Promise.race([once(ffmpeg.stdin, 'drain'), finished.then(() => { throw new Error('Video encoder closed early.') })])
      }
    }
    ffmpeg.stdin.end(); await finished
    progress('Finishing your film…')
    const seconds = project.shots.reduce((n, s) => n + s.duration, 0)
    // Original ambient score synthesized in ffmpeg; no samples or network services.
    const args = ['-hide_banner', '-loglevel', 'error', '-y', '-i', intermediate]
    if (project.music) args.push('-f', 'lavfi', '-i', `aevalsrc=0.045*sin(2*PI*110*t)+0.028*sin(2*PI*164.81*t)+0.018*sin(2*PI*220*t):s=44100:d=${seconds}`, '-map', '0:v:0', '-map', '1:a:0', '-af', `afade=t=in:d=1,afade=t=out:st=${seconds - 1}:d=1`, '-c:a', 'aac', '-b:a', '128k')
    args.push('-c:v', 'copy', '-movflags', '+faststart', output)
    await runProcess('ffmpeg', args)
    await writeFile(path.join(directory, 'project.cinema.json'), JSON.stringify(project, null, 2))
  } finally {
    if (ffmpeg.exitCode === null) ffmpeg.kill('SIGKILL')
    await finished.catch(() => {})
    await rm(intermediate, { force: true })
  }
}
