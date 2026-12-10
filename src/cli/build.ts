import { writeFile, mkdir, rename, rm, readdir, cp } from 'node:fs/promises'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { compile, total } from './compile.js'
import type { Config } from './config.js'
import type { Compiled } from './compile.js'
import { Progress, logRouter } from './progress.js'
import { renderVideo, muxAudio } from '../targets/video.js'
import { renderSlides, renderPdf } from '../targets/slides.js'
import { renderWeb } from '../targets/web.js'
import { renderPptx } from '../targets/pptx.js'
import { renderMarkdown } from '../targets/markdown.js'
import { narrate, engineFor, writeCaptions } from '../tts/index.js'
import { extractParams } from '../targets/params.js'
import { checkAll } from '../core/verify.js'
import { unseenElements } from '../core/sync.js'
import { writeReport } from './report.js'
import { totalDuration } from '../core/timeline.js'
import { iconFor, stripIcon } from '../core/icons.js'
import { iconDataUri } from '../core/icons-node.js'

export const BUILD_STAGES = ['Layout', 'Narration', 'Slides', 'Web', 'Video']

/** Build every output for one .explain file, reporting each stage. Returns the exit code. */
export async function build(file: string, cfg: Config, p = new Progress(BUILD_STAGES)): Promise<number> {
  const missing = await ffmpegMissing(cfg)
  if (missing) { p.fail(missing); return 1 }
  p.start('Layout', path.basename(file))
  const r = await compile(file, cfg.fps)
  if ('error' in r) { p.fail(r.error); return r.error.includes('verifier') ? 2 : 1 }
  for (const w of r.warnings) console.error(`  ! scene ${w.scene}: ${w.message}`)
  // Build into a staging dir next to the destination, then move files in at the end: a failed build never
  // leaves a half-written destination, and a previous good build stays intact until the new one is complete.
  const finalOut = cfg.out
  const staging = `${finalOut}.building`
  await rm(staging, { recursive: true, force: true })
  await mkdir(staging, { recursive: true })
  // Whatever happens below (a failed stage, a thrown error), the staging folder does not outlive the build.
  try { return await buildStaged(file, { ...cfg, out: staging }, finalOut, r, p) }
  finally { await rm(staging, { recursive: true, force: true }) }
}

/** video and narration both shell out to ffmpeg/ffprobe; say so before any work (or any paid model call) is done. */
export async function ffmpegMissing(cfg: Pick<Config, 'audio' | 'video'>): Promise<string | null> {
  if (!cfg.video && !cfg.audio) return null
  const found = (bin: string) => new Promise<boolean>((resolve) => execFile(bin, ['-version'], (e) => resolve(!e)))
  if ((await found('ffmpeg')) && (await found('ffprobe'))) return null
  return 'ffmpeg and ffprobe were not found on PATH. Install ffmpeg (macOS: brew install ffmpeg, Debian/Ubuntu: sudo apt install ffmpeg), or pass --no-video --no-audio to build only the slides and the web page.'
}

async function buildStaged(file: string, cfg: Config, finalOut: string, r: Exclude<Compiled, { error: string }>, p: Progress): Promise<number> {
  const log = logRouter(p), staging = cfg.out
  const { doc, scenes, check, source, warnings } = r
  const trans = scenes.filter((s) => s.transition).length
  p.done(`${scenes.length} scenes${trans ? `, ${trans} certified transitions` : ''}, ${check.frames} frames verified, 0 overlaps, ${scenes[0]?.size?.w}x${scenes[0]?.size?.h}`)

  if (cfg.audio) {
    const chosen = cfg.voice ?? doc.meta.voice, audioDir = path.join(cfg.out, 'audio')
    let spec = chosen ?? defaultVoice(doc.meta.lang)
    p.start('Narration', `${spec}, loading model`)
    try { await narrate(scenes, audioDir, engineFor(spec, log), log) }
    catch (e) {
      // Only the voice nobody asked for may be swapped; a voice from --voice, the config or the file is a decision.
      const fallback = chosen ? undefined : fallbackVoice(spec, doc.meta.lang)
      if (!fallback) { p.fail(`narration failed (${spec}): ${narrationHelp(spec, e)}`); return 1 }
      p.warn(`${spec} is not available, falling back to ${fallback}. Reason: ${narrationHelp(spec, e, true)}`)
      await rm(audioDir, { recursive: true, force: true })
      const first = spec; spec = fallback
      p.start('Narration', `${spec} (instead of ${first})`)
      try { await narrate(scenes, audioDir, engineFor(spec, log), log) }
      catch (e2) { p.fail(`narration failed (${spec}): ${narrationHelp(spec, e2)}`); return 1 }
    }
    const cues = scenes.reduce((a, s) => a + (s.audio?.cues?.length ?? 0), 0)
    const re = checkAll(scenes, cfg.fps) // reveal times moved to speech cues; geometry did not, but prove it anyway
    if (re.violations.length) { p.fail(`verifier failed after sync (compiler bug): ${JSON.stringify(re.violations[0])}`); return 2 }
    const unseen = scenes.flatMap((s, i) => unseenElements(s).map((id) => `scene ${i + 1}: ${id}`))
    if (unseen.length) { p.fail(`elements never appear before the scene ends (compiler bug): ${unseen.slice(0, 5).join(', ')}`); return 2 }
    p.done(`${scenes.filter((s) => s.audio).length} clips${cues ? `, ${cues} synced cues` : ''}, ${total(scenes).toFixed(1)}s of scenes, video length ${totalDuration(scenes).toFixed(1)}s, re-verified ${re.frames} frames`)
  }
  await writeCaptions(scenes, cfg.out)
  await writeFile(path.join(cfg.out, 'layout.json'), JSON.stringify(scenes, null, 1))
  await writeReport(path.join(cfg.out, 'report.html'), { file, scenes, check, warnings, fps: cfg.fps })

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
    p.update(doc.meta.music && doc.meta.music !== 'none' ? `mixing narration, ${doc.meta.music} music bed and effects` : 'muxing audio')
    await muxAudio(scenes, silent, final, { music: doc.meta.music, sfx: doc.meta.sfx })
    await rm(silent, { force: true }) // an intermediate; two video files in the output make people ask which one to use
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
  const { doc, scenes, check, warnings } = r
  for (const w of warnings) console.error(`  ! scene ${w.scene}: ${w.message}`)
  // A writer who cannot see the frame (an agent, or anyone using `check` alone) still learns which picture each label got.
  const icons = doc.scenes.map((s) => {
    const labels = doc.meta.icons === false ? [] : s.kind === 'flow' ? s.nodes : s.kind === 'grid' ? s.cards.map((c) => c.title) : []
    return labels.map((l) => { const name = iconFor(l), ok = !!name && !!iconDataUri(name, '#000000'); return { label: stripIcon(l), name: ok ? name! : 'none', unknown: /^@/.test(l) && !ok ? name : undefined } })
  })
  icons.forEach((xs, i) => xs.forEach((x) => { if (x.unknown) console.error(`  ! scene ${i + 1}: unknown icon "@${x.unknown}" on "${x.label}"; any Lucide icon name works (lucide.dev/icons)`) }))
  const extra = [doc.meta.lang && `lang ${doc.meta.lang}`, doc.meta.voice && `voice ${doc.meta.voice}`, extractParams(r.source).length && `${extractParams(r.source).length} params`].filter(Boolean).join(', ')
  // Before narration exists, show the estimated narrated length (scenes plus transitions), not the layout floor.
  const est = (s: (typeof scenes)[number]) => s.estDur ?? s.dur
  const estTotal = scenes.reduce((a, s, i) => a + est(s) + (s.transition && i < scenes.length - 1 ? s.transition.duration : 0), 0)
  console.log(`${file}: ok. ${scenes.length} scenes, about ${estTotal.toFixed(1)}s, ${doc.meta.aspect} ${doc.meta.style ?? doc.meta.theme}${extra ? ', ' + extra : ''}, ${check.frames} frames verified`)
  scenes.forEach((s, i) => {
    console.log(`  ${String(i + 1).padStart(2)}. ${s.kind.padEnd(9)} ${est(s).toFixed(1)}s${s.say ? '  say: ' + s.say.slice(0, 60) + (s.say.length > 60 ? '…' : '') : ''}`)
    if (icons[i]?.length) console.log(`      icons: ${icons[i].map((x) => `${x.label}=${x.name}`).join(', ')}`)
    if (s.transition) console.log(`      ↳ ${s.transition.kind} ${s.transition.duration}s (${s.transition.mode}${s.transition.shared.length ? ', shared: ' + s.transition.shared.map((x) => x.split(':')[1]).join(', ') : ''})`)
  })
  return 0
}

/** The system voice that can stand in when the default neural voice cannot load. English on macOS only: `say` reading Hindi with an English voice is worse than a clear error. */
export function fallbackVoice(spec: string, lang?: string): string | undefined {
  const english = (lang ?? 'en').toLowerCase().split('-')[0] === 'en'
  return process.platform === 'darwin' && english && !spec.startsWith('say:') ? 'say:Samantha' : undefined
}

/** The engine's own message, plus what to do about the failures people actually hit. */
function narrationHelp(spec: string, e: unknown, brief = false): string {
  const full = e instanceof Error ? e.message : String(e), hints: string[] = []
  // brief: the build is carrying on with another voice, so one line of cause is enough
  const msg = brief ? full.trim().split('\n')[0] : full
  if (/\b401\b|token has expired|RepositoryNotFound/i.test(full)) hints.push('Hugging Face refused the model download. The usual cause is a stale saved login: run `hf auth logout` (older installs: `huggingface-cli logout`) or unset HF_TOKEN, then build again.')
  if (!brief && !spec.startsWith('say:')) hints.push('Other ways forward: --voice say:Samantha (macOS system voice), --no-audio, or `explain doctor` to check the voice setup.')
  return [msg.trim(), ...hints.map((h) => `  hint: ${h}`)].join('\n')
}

/** Best available offline voice per language (Kokoro voices; see docs/TTS.md). */
export function defaultVoice(lang?: string): string {
  const l = (lang ?? 'en').toLowerCase().split('-')[0]
  return ({ en: 'kokoro:af_heart', hi: 'kokoro:hf_alpha', es: 'kokoro:ef_dora', fr: 'kokoro:ff_siwis', it: 'kokoro:if_sara', pt: 'kokoro:pf_dora', ja: 'kokoro:jf_alpha', zh: 'kokoro:zf_xiaobei' } as Record<string, string>)[l] ?? 'say:Samantha'
}
