import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { access } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { CACHE_DIR } from '../tts/index.js'
const run = promisify(execFile)

type Row = { name: string; ok: boolean | 'warn'; detail: string; fix?: string }

/** explain doctor: check every external dependency and say exactly how to fix what is missing. */
export async function doctor(): Promise<number> {
  const rows: Row[] = []
  const v = (m: RegExpMatchArray | null) => m?.[1] ?? '?'
  rows.push({ name: 'node', ok: +process.versions.node.split('.')[0] >= 20, detail: process.versions.node, fix: 'install Node 20 or newer' })
  rows.push(await probe('ffmpeg', ['-version'], /ffmpeg version (\S+)/, 'brew install ffmpeg'))
  rows.push(await probe('ffprobe', ['-version'], /ffprobe version (\S+)/, 'brew install ffmpeg'))
  try { await import('skia-canvas'); rows.push({ name: 'skia-canvas', ok: true, detail: 'native module loads' }) }
  catch (e) { rows.push({ name: 'skia-canvas', ok: false, detail: (e as Error).message.split('\n')[0], fix: 'npm rebuild skia-canvas' }) }
  rows.push(await probe('say (macOS voice)', ['-v', '?'], /(Samantha)/, 'macOS only; use --voice kokoro:af_heart elsewhere', 'say', 'warn'))
  rows.push(await probe('uv (Python, for Kokoro/Indic voices)', ['--version'], /uv (\S+)/, 'curl -LsSf https://astral.sh/uv/install.sh | sh', 'uv', 'warn'))
  const venv = path.join('tts', '.venv')
  rows.push({ name: 'tts/.venv (Kokoro sidecar)', ok: (await exists(venv)) ? true : 'warn', detail: (await exists(venv)) ? venv : 'not installed', fix: 'cd tts && uv sync   (about 1.4 GB, one-off)' })
  const kokoro = path.join(os.homedir(), '.cache', 'huggingface', 'hub', 'models--hexgrad--Kokoro-82M')
  rows.push({ name: 'Kokoro-82M weights', ok: (await exists(kokoro)) ? true : 'warn', detail: (await exists(kokoro)) ? kokoro : 'not downloaded (327 MB, fetched on first narration)' })
  rows.push({ name: 'narration cache', ok: true, detail: CACHE_DIR })
  // espeak-ng (used by Kokoro for out-of-dictionary words) keeps its data path in a fixed buffer; long project paths break it.
  const espeakPath = path.resolve('tts/.venv/lib/python3.12/site-packages/espeakng_loader/espeak-ng-data')
  rows.push({ name: 'project path length (espeak-ng limit)', ok: espeakPath.length <= 150 ? true : 'warn', detail: `${espeakPath.length} chars${espeakPath.length > 150 ? ', Kokoro will fail to load phoneme data' : ''}`, fix: 'move or clone the project to a shorter path, e.g. ~/explain' })
  const key = process.env.OPENROUTER_API_KEY ? 'OPENROUTER_API_KEY' : process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY ? 'GEMINI/GOOGLE_API_KEY' : ''
  rows.push({ name: 'LLM key (for make/gen)', ok: key ? true : 'warn', detail: key || 'none in .env or shell', fix: 'put OPENROUTER_API_KEY=... in .env' })
  for (const f of ['Helvetica Neue', 'Kohinoor Devanagari', 'Tamil Sangam MN']) rows.push(await font(f))

  for (const r of rows) console.log(`${r.ok === true ? '✓' : r.ok === 'warn' ? '!' : '✗'} ${r.name.padEnd(36)} ${r.detail}${r.ok !== true && r.fix ? `\n    fix: ${r.fix}` : ''}`)
  const bad = rows.filter((r) => r.ok === false).length, warn = rows.filter((r) => r.ok === 'warn').length
  console.log(bad ? `\n${bad} problem${bad > 1 ? 's' : ''}: video export will not work` : warn ? `\nok for building; ${warn} optional item${warn > 1 ? 's' : ''} missing` : '\nall good')
  return bad ? 1 : 0
}

async function probe(name: string, args: string[], re: RegExp, fix: string, cmd = name, missing: boolean | 'warn' = false): Promise<Row> {
  try { const { stdout, stderr } = await run(cmd, args); return { name, ok: true, detail: re.exec(stdout + stderr)?.[1] ?? 'found' } }
  catch { return { name, ok: missing, detail: 'not found', fix } }
}
const exists = (p: string) => access(p).then(() => true, () => false)
async function font(family: string): Promise<Row> {
  try {
    const { FontLibrary } = await import('skia-canvas')
    const ok = FontLibrary.has(family)
    return { name: `font: ${family}`, ok: ok ? true : 'warn', detail: ok ? 'installed' : 'missing, per-glyph fallback will be used' }
  } catch { return { name: `font: ${family}`, ok: 'warn', detail: 'cannot query' } }
}
