import { writeFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { generate } from '../llm/generate.js'
import { clientFromEnv } from '../llm/client.js'
import { build, BUILD_STAGES } from './build.js'
import { loadConfig } from './config.js'
import { Progress } from './progress.js'

/** explain make "<topic>" [--lang hi] [--seconds 90] [-o dir] [--voice ...] [--preview]: topic → .explain → every output. */
export async function make(topic: string, args: string[]): Promise<number> {
  const opt = (k: string) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined }
  const lang = opt('--lang') ?? 'en', seconds = parseInt(opt('--seconds') ?? '90'), audience = opt('--audience'), tone = opt('--tone')
  const slug = topic.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'explainer'
  const outDir = opt('-o') ?? path.join('out', slug), file = path.join(outDir, `${slug}.explain`)
  const p = new Progress(['Script', ...BUILD_STAGES])
  let client
  try { client = clientFromEnv() } catch (e) { p.fail((e as Error).message); return 1 }
  p.start('Script', `${client.name}: "${topic}" (${lang}, ~${seconds}s)`)
  let r
  try {
    r = await generate({ topic, lang, seconds, audience, tone, client, log: (m) => p.update(`${client!.name}: ${m}`) })
  } catch (e) { p.fail(`script generation failed: ${(e as Error).message}`); return 1 }
  await mkdir(outDir, { recursive: true })
  await writeFile(file, r.source)
  p.done(`${r.doc.scenes.length} scenes in ${r.attempts} attempt${r.attempts > 1 ? 's' : ''} → ${file}`)
  const cfg = await loadConfig(file, ['-o', outDir, ...args.filter((a) => a !== '-o' && a !== outDir)])
  cfg.out = outDir
  return build(file, cfg, p)
}
