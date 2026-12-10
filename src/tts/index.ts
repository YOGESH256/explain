import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdir, copyFile, access } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import os from 'node:os'
import path from 'node:path'
import type { ResolvedScene } from '../core/types.js'
import { FADE } from '../core/draw.js'
import { syncToCues } from '../core/sync.js'
import { sharedSidecar } from './sidecar.js'
import { writeCaptions } from './captions.js'
const run = promisify(execFile)

export interface TtsEngine {
  name: string
  /** file extension the engine writes (default aiff) */
  ext?: string
  synth(text: string, out: string): Promise<void>
}

/** Content-addressed clip cache: <cache>/<sha256(engine name + text)>.<ext>. Editing one sentence re-synthesizes one clip. */
export const CACHE_DIR = process.env.EXPLAIN_CACHE ?? path.join(os.homedir(), '.cache', 'explain', 'tts')
async function synthCached(engine: TtsEngine, text: string, out: string, stats: { hit: number; miss: number }) {
  const key = createHash('sha256').update(`${engine.name}\n${text}`).digest('hex')
  const cached = path.join(CACHE_DIR, `${key}.${engine.ext ?? 'aiff'}`)
  try { await access(cached); await copyFile(cached, out); stats.hit++; return } catch {}
  await engine.synth(text, out)
  stats.miss++
  try { await mkdir(CACHE_DIR, { recursive: true }); await copyFile(out, cached + '.tmp'); await (await import('node:fs/promises')).rename(cached + '.tmp', cached) } catch {}
}

export { writeCaptions, srt, vtt, cues } from './captions.js'
export { langMeasurer, localizeFonts, fontStack, scriptOf } from './lang.js'
export { Sidecar, sharedSidecar, closeSharedSidecar } from './sidecar.js'

// ---------- engines ----------

/** macOS built-in TTS. Offline, zero install, English only in practice. */
export const macSayEngine = (voice: string): TtsEngine => ({
  name: `say:${voice}`, ext: 'aiff',
  // `--` ends option parsing: narration such as "-10 degrees" or "-f/etc/hosts" is text to speak, never a flag.
  async synth(text, out) { await run('say', ['-v', voice, '-o', out, '--', text]) },
})

/** Kokoro-82M through the Python sidecar. Voice id's first letter is the language (a, b, h, ...). */
export const kokoro = (voice = 'af_heart', log?: (s: string) => void): TtsEngine => ({
  name: `kokoro:${voice}`, ext: 'wav',
  async synth(text, out) { await sharedSidecar(log).synth('kokoro', voice, text, out) },
})

/** AI4Bharat Indic Parler-TTS through the sidecar. Voice: `hi-IN-female`, `ta-IN-male`, or a speaker name. */
export const indic = (voice = 'hi-IN-female', log?: (s: string) => void, description?: string): TtsEngine => ({
  name: `indic:${voice}`, ext: 'wav',
  async synth(text, out) { await sharedSidecar(log).synth('indic', voice, text, out, description ? { description } : {}) },
})

// ---------- registry ----------

export const ENGINES = ['say', 'kokoro', 'indic', 'piper'] as const
export type EngineName = (typeof ENGINES)[number]

/** `say:Samantha` -> { engine: 'say', voice: 'Samantha' }. A bare name means `say:`. */
export function parseVoice(spec: string): { engine: EngineName; voice: string } {
  const i = spec.indexOf(':')
  if (i < 0) return { engine: 'say', voice: spec }
  const engine = spec.slice(0, i) as EngineName, voice = spec.slice(i + 1)
  if (!ENGINES.includes(engine)) throw new Error(`unknown TTS engine "${engine}" in --voice ${spec}; known: ${ENGINES.join(', ')}`)
  return { engine, voice }
}

/** Build the engine for a `--voice` spec. */
export function engineFor(spec: string, log?: (s: string) => void): TtsEngine {
  const { engine, voice } = parseVoice(spec)
  switch (engine) {
    case 'say': return macSayEngine(voice || 'Samantha')
    case 'kokoro': return kokoro(voice || 'af_heart', log)
    case 'indic': return indic(voice || 'hi-IN-female', log)
    case 'piper': throw new Error('piper engine is not implemented yet (see docs/TTS.md)')
  }
}

/**
 * Backwards-compatible entry used by the CLI: `macSay('Samantha')` is macOS say, and any
 * `engine:voice` spec routes through the registry so `--voice kokoro:hf_alpha` works unchanged.
 */
export const macSay = (spec: string): TtsEngine => engineFor(spec)

export async function audioDuration(file: string): Promise<number> {
  const { stdout } = await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file])
  return parseFloat(stdout)
}

/**
 * Synthesize every scene's `say` text, then stretch scene durations so narration always fits.
 * Also writes captions.srt / captions.vtt in the parent of `dir` (the output directory).
 */
export async function narrate(scenes: ResolvedScene[], dir: string, engine: TtsEngine, log = (s: string) => {}) {
  await mkdir(dir, { recursive: true })
  const stats = { hit: 0, miss: 0 }
  for (let i = 0; i < scenes.length; i++) {
    const s = scenes[i]
    if (!s.say) continue
    const ext = engine.ext ?? 'aiff', n = String(i + 1).padStart(2, '0')
    const file = path.join(dir, `${n}.${ext}`)
    if (s.segments && s.segments.length > 1) {
      // One clip per spoken unit, then concatenated with a short gap: the cue times are exact, no alignment model needed.
      const parts: string[] = [], cues: NonNullable<ResolvedScene['audio']>['cues'] = [], gaps: number[] = s.segments.map(() => GAP)
      let at = 0
      for (let k = 0; k < s.segments.length; k++) {
        const seg = s.segments[k], f = path.join(dir, `${n}-${k + 1}.${ext}`)
        await synthCached(seg.voice ? engineFor(seg.voice, log) : engine, seg.text, f, stats)
        const d = await audioDuration(f)
        if (seg.pauseBefore && k) { at += seg.pauseBefore; gaps[k - 1] = GAP + seg.pauseBefore }
        cues.push({ item: seg.item, start: at, end: at + d, text: seg.text })
        parts.push(f); at += d + GAP
      }
      await concatWithGaps(parts, file, gaps)
      const dur = await audioDuration(file)
      s.audio = { file, dur, cues }
      syncToCues(s)
    } else {
      await synthCached(engine, s.say, file, stats)
      const dur = await audioDuration(file)
      s.audio = { file, dur }
    }
    s.dur = Math.max(s.dur, FADE + s.audio.dur + 0.8)
    log(`narration ${i + 1}: ${s.audio.dur.toFixed(1)}s${s.audio.cues ? `, ${s.audio.cues.length} cues` : ''} (${engine.name})`)
  }
  log(`narration cache: ${stats.hit} hits, ${stats.miss} synthesized`)
  await writeCaptions(scenes, path.dirname(path.resolve(dir)))
}

const GAP = 0.35
/** Concatenate clips with silence after each (gaps[i] seconds after clip i; wav output, 24 kHz mono). */
async function concatWithGaps(parts: string[], out: string, gaps: number[] | number) {
  const inputs = parts.flatMap((p) => ['-i', p])
  const g = (i: number) => (typeof gaps === 'number' ? gaps : gaps[i] ?? GAP)
  const chain = parts.map((_, i) => `[${i}:a]aresample=24000,aformat=channel_layouts=mono,apad=pad_dur=${g(i)}[a${i}]`).join(';')
  const concat = parts.map((_, i) => `[a${i}]`).join('') + `concat=n=${parts.length}:v=0:a=1[out]`
  await run('ffmpeg', ['-y', '-loglevel', 'error', ...inputs, '-filter_complex', `${chain};${concat}`, '-map', '[out]', out])
}
