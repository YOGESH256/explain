import { writeFile, mkdir, rename, rm, readdir, cp } from 'node:fs/promises'
import path from 'node:path'
import { compile, total } from './compile.js'
import type { Config } from './config.js'
import { Progress, logRouter } from './progress.js'
import { renderVideo, muxAudio } from '../targets/video.js'
import { renderSlides, renderPdf } from '../targets/slides.js'
import { renderWeb } from '../targets/web.js'
import { renderPptx } from '../targets/pptx.js'
import { renderMarkdown } from '../targets/markdown.js'
import { narrate, engineFor, writeCaptions } from '../tts/index.js'
import { extractParams } from '../targets/params.js'
import { checkAll } from '../core/verify.js'

export const BUILD_STAGES = ['Layout', 'Narration', 'Slides', 'Web', 'Video']

/** Build every output for one .explain file, reporting each stage. Returns the exit code. */
export async function build(file: string, cfg: Config, p = new Progress(BUILD_STAGES)): Promise<number> {
  const log = logRouter(p)
  p.start('Layout', path.basename(file))
  const r = await compile(file, cfg.fps)
  if ('error' in r) { p.fail(r.error); return r.error.includes('verifier') ? 2 : 1 }
  const { doc, scenes, check, source } = r
  // Build into a staging dir next to the destination, then move files in at the end: a failed build never
  // leaves a half-written destination, and a previous good build stays intact until the new one is complete.
  const finalOut = cfg.out
  const staging = `${finalOut}.building`
  await rm(staging, { recursive: true, force: true })
  await mkdir(staging, { recursive: true })
  cfg = { ...cfg, out: staging }
  p.done(`${scenes.length} scenes, ${check.frames} frames verified, 0 overlaps, ${scenes[0]?.size?.w}x${scenes[0]?.size?.h}`)

  if (cfg.audio) {
    const spec = cfg.voice ?? doc.meta.voice ?? defaultVoice(doc.meta.lang)
    p.start('Narration', `${spec}, loading model`)
    try { await narrate(scenes, path.join(cfg.out, 'audio'), engineFor(spec, log), log) }
    catch (e) { p.fail(`narration failed (${spec}): ${(e as Error).message}`); return 1 }
    const cues = scenes.reduce((a, s) => a + (s.audio?.cues?.length ?? 0), 0)
    const re = checkAll(scenes, cfg.fps) // reveal times moved to speech cues; geometry did not, but prove it anyway
    if (re.violations.length) { p.fail(`verifier failed after sync (compiler bug): ${JSON.stringify(re.violations[0])}`); return 2 }
    p.done(`${scenes.filter((s) => s.audio).length} clips${cues ? `, ${cues} synced cues` : ''}, ${total(scenes).toFixed(1)}s total, re-verified ${re.frames} frames`)
  }
  await writeCaptions(scenes, cfg.out)
  await writeFile(path.join(cfg.out, 'layout.json'), JSON.stringify(scenes, null, 1))

  p.start('Slides')
  const slides = await renderSlides(scenes, path.join(cfg.out, 'slides'))
  await renderPdf(scenes, path.join(cfg.out, 'slides.pdf'))
  await renderPptx(scenes, path.join(cfg.out, 'slides.pptx'), path.basename(file, '.explain'))
  await writeFile(path.join(cfg.out, 'slides.md'), renderMarkdown(doc, path.basename(file, '.explain')))
  p.done(`${slides.length} png, pdf, pptx, md`)

  if (cfg.web) {
    p.start('Web')
    await renderWeb(scenes, path.join(cfg.out, 'index.html'), path.basename(file, '.explain'), { source })
    const n = extractParams(source).length
    p.done(`index.html${n ? `, explorable with ${n} params` : ''}`)
  }
  if (cfg.video) {
    p.start('Video', 'starting ffmpeg')
    const silent = path.join(cfg.out, 'video-silent.mp4'), final = path.join(cfg.out, 'video.mp4')
    const rep = await renderVideo(scenes, silent, cfg.fps, log, { preview: cfg.preview })
    p.update('muxing audio')
    await muxAudio(scenes, silent, final)
    p.done(`${rep.frames} frames ${rep.width}x${rep.height} → ${path.join(finalOut, 'video.mp4')}`)
  }
  await publish(staging, finalOut)
  console.log(`\ndone in ${p.total()}s → ${path.resolve(finalOut)}\n  open ${path.join(finalOut, cfg.video ? 'video.mp4' : 'index.html')}`)
  return 0
}

/** Move every staged entry into the destination (rename per entry, cross-device fallback to copy), then drop staging. */
async function publish(staging: string, dest: string) {
  await mkdir(dest, { recursive: true })
  for (const name of await readdir(staging)) {
    const from = path.join(staging, name), to = path.join(dest, name)
    await rm(to, { recursive: true, force: true })
    try { await rename(from, to) } catch { await cp(from, to, { recursive: true }); await rm(from, { recursive: true, force: true }) }
  }
  await rm(staging, { recursive: true, force: true })
}

export async function check(file: string, cfg: Config): Promise<number> {
  const r = await compile(file, cfg.fps)
  if ('error' in r) { console.error(r.error); return r.error.includes('verifier') ? 2 : 1 }
  const { doc, scenes, check } = r
  const extra = [doc.meta.lang && `lang ${doc.meta.lang}`, doc.meta.voice && `voice ${doc.meta.voice}`, extractParams(r.source).length && `${extractParams(r.source).length} params`].filter(Boolean).join(', ')
  console.log(`${file}: ok. ${scenes.length} scenes, ${total(scenes).toFixed(1)}s, ${doc.meta.aspect} ${doc.meta.theme}${extra ? ', ' + extra : ''}, ${check.frames} frames verified`)
  scenes.forEach((s, i) => console.log(`  ${String(i + 1).padStart(2)}. ${s.kind.padEnd(9)} ${s.dur.toFixed(1)}s${s.say ? '  say: ' + s.say.slice(0, 60) + (s.say.length > 60 ? '…' : '') : ''}`))
  return 0
}

/** Best available offline voice per language (Kokoro voices; see docs/TTS.md). */
export function defaultVoice(lang?: string): string {
  const l = (lang ?? 'en').toLowerCase().split('-')[0]
  return ({ en: 'kokoro:af_heart', hi: 'kokoro:hf_alpha', es: 'kokoro:ef_dora', fr: 'kokoro:ff_siwis', it: 'kokoro:if_sara', pt: 'kokoro:pf_dora', ja: 'kokoro:jf_alpha', zh: 'kokoro:zf_xiaobei' } as Record<string, string>)[l] ?? 'say:Samantha'
}
