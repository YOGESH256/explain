import { writeFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { generate } from '../llm/generate.js'
import { clientFromEnv } from '../llm/client.js'

/** explain gen "<topic>" [--lang hi] [--seconds 90] [-o file.explain] */
export async function gen(topic: string, args: string[]): Promise<number> {
  const opt = (k: string) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined }
  const lang = opt('--lang') ?? 'en', seconds = parseInt(opt('--seconds') ?? '90'), audience = opt('--audience'), tone = opt('--tone')
  const out = opt('-o') ?? topic.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) + '.explain'
  let client
  try { client = clientFromEnv() } catch (e) { console.error((e as Error).message); return 1 }
  try {
    const r = await generate({ topic, lang, seconds, audience, tone, client, log: (m) => console.log('  ' + m) })
    await mkdir(path.dirname(path.resolve(out)), { recursive: true })
    await writeFile(out, r.source)
    console.log(`wrote ${out} (${r.doc.scenes.length} scenes, ${r.attempts} attempt${r.attempts > 1 ? 's' : ''})\nnext: explain build ${out}`)
    return 0
  } catch (e) { console.error(`generation failed: ${(e as Error).message}`); return 1 }
}
