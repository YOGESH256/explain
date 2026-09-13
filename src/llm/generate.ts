import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import AjvMod from 'ajv/dist/2020.js'
const Ajv: any = (AjvMod as any).default ?? AjvMod // CJS default-export shim under NodeNext
import type { LlmClient } from './client.js'
import type { Document } from '../core/types.js'
import { DEFAULT_META } from '../core/types.js'
import { print } from '../core/print.js'
import { parseDocument } from '../core/dsl.js'
import { layoutAll, LayoutError } from '../core/layout.js'
import { skiaMeasurer } from '../core/measure-node.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const schemaPath = path.join(here, '..', '..', 'docs', 'explain.schema.json')

export interface GenOptions { topic: string; lang?: string; seconds?: number; audience?: string; tone?: string; client: LlmClient; log?: (s: string) => void; maxAttempts?: number }
export interface GenResult { source: string; doc: Document; outline: string; attempts: number }

const LANG_NAMES: Record<string, string> = { en: 'English', hi: 'Hindi (Devanagari script; keep technical terms like API, DNS, HTTPS in Latin letters)', es: 'Spanish', fr: 'French', ta: 'Tamil', mr: 'Marathi', pt: 'Portuguese', it: 'Italian', ja: 'Japanese', zh: 'Chinese' }

const OUTLINE_SYSTEM = `You write scripts for short explainer videos on ANY subject: science, history, health, cooking, money, sport, art,
everyday life, and also technology when the topic is technical. Concrete, vivid, accurate, no filler.
Read the topic literally and in its own domain. "Sleep" is about sleeping unless the topic says software. Never
reinterpret a general topic as a programming topic. If the topic asks for a tone (funny, gentle, dramatic), keep it
throughout, in the narration and in the on-screen text.

Plan 6 to 10 scenes. Scene types and what they are good for:
- title: opening. one line + subtitle.
- flow: a chain of 2-5 named stages with arrows (A -> B -> C): a process, a journey, a cause-and-effect chain. Names 1-3 words.
- zoom: zoom into ONE stage of the immediately preceding flow, with a one-sentence note. Must follow a flow.
- steps: 3-5 numbered steps, each a short title + one-line body: a recipe, a routine, a how-to.
- compare: two sides, 2-5 rows of short contrasting phrases: before/after, myth/fact, A vs B.
- grid: 2-6 cards, title + one line each: kinds, causes, examples, benefits.
- table: header + 2-6 rows, 2-4 columns, short cells: numbers, categories, comparisons.
- timeline: 3-6 dated events: history, a life, a day.
- equation: one short TeX formula (\\frac, \\sum, \\text{...}) + caption: for maths, physics, finance, or any real formula.
- tree: a hierarchy of 2-12 short labels (root, children indented): taxonomies, org charts, decision trees, breakdowns.
- cells: an array (row) or stack (column) of 1-12 short values with optional highlighted cells: memory, arrays, queues, steps of an algorithm.
- code: 3-12 short lines: ONLY for programming topics. Never for anything else.
- callout: one key insight (1-3 sentences) with a short title.
- quote: a real, verifiable quotation with attribution, or skip.
- chart: bar, line or pie with 2-8 "label | value" points: any real numbers you are confident about (shares, growth, counts). Use unit for %, GW, km.
- number: one big number with a short label, for a single striking fact (e.g. 8,760 hours). Counts up on screen.
- beat: one word or number full screen for two seconds: a hook or a punchline.
- list: closing takeaways, 3-5 bullets.
Continuity: when two consecutive flow scenes share node names, give the second one transition "morph" so the shared
boxes move instead of cutting. Use " ... " inside narration for a dramatic pause.
Never use image (it needs a real file). Prefer a chart or number over a sentence whenever the point is quantitative.
Narration: the scene "say" is a short intro (0-2 sentences). Then EVERY item of a steps/list/grid/compare/table/timeline
scene and every node of a flow gets its own spoken sentence or two: the item appears on screen exactly when its
sentence starts and is highlighted while it is spoken. Write these per item. Natural speech, no bullet-speak, no markdown,
no backticks, no symbols that cannot be read aloud. Pace ~2.5 words per second.
Write the outline as plain text: one line per scene "N. <type>: <what it shows> | say: <intro>" followed by one indented
line per item "   - <item text> :: <spoken sentence for this item>".`

const EMIT_SYSTEM = (schema: string) => `Convert the outline into a JSON document that validates against this JSON Schema exactly. Output only JSON.
Rules: "meta" always {"theme":"dark","aspect":"16:9"} plus "lang" when given. Every scene has "kind" and "say".
For "tree" give "nodes": [{"label","depth"}] in document order; for "cells" give "layout", "values", "highlight" (1-based) and "indexed": true.
"say" is spoken aloud: plain sentences, no markdown, no backticks, no code formatting. Keep the requested tone.
Set "transition": {"kind":"morph"} on a scene that shares element text with the previous scene, "pan" for a change of subject.
Per-item narration: append " :: <spoken sentence>" to each item string (list items, steps/grid "body", compare row cells
(right cell), table row cells (last cell), timeline labels). For flow scenes fill "nodeSay" (one sentence per node, or null).
The scene "say" is then only the intro.
Text lengths must respect the schema maxLength values; keep everything short, this is a video frame not a page.
"zoom.target" must equal one node string of the flow scene right before it. No markdown, no code fences.
Schema:
${schema}`

export async function generate(o: GenOptions): Promise<GenResult> {
  const log = o.log ?? (() => {}), lang = o.lang ?? 'en', seconds = o.seconds ?? 90, maxAttempts = o.maxAttempts ?? 3
  const schema = JSON.parse(await readFile(schemaPath, 'utf8'))
  const ajv = new Ajv({ allErrors: true, strict: false })
  const validate = ajv.compile(schema)
  // Per-kind validators give readable feedback ("scene 5 (grid): cards must have at least 2 items") instead of
  // the union's cross-product of errors.
  const byKind: Record<string, any> = {}
  for (const branch of schema.$defs.scene.oneOf) {
    const kind = branch.allOf[1].properties.kind.const
    byKind[kind] = ajv.compile({ $defs: schema.$defs, ...branch })
  }
  const explain = (data: any): string => {
    const out: string[] = []
    if (!Array.isArray(data.scenes) || !data.scenes.length) return 'scenes must be a non-empty array'
    data.scenes.forEach((sc: any, i: number) => {
      const v = byKind[sc?.kind]
      if (!v) { out.push(`scene ${i + 1}: unknown kind "${sc?.kind}" (allowed: ${Object.keys(byKind).join(', ')})`); return }
      if (!v(sc)) out.push(`scene ${i + 1} (${sc.kind}): ` + v.errors.slice(0, 3).map((e: any) => `${e.instancePath.replace(/^\//, '') || 'scene'} ${e.message}`).join('; '))
    })
    if (!out.length) out.push(validate.errors!.slice(0, 3).map((e: any) => `${e.instancePath} ${e.message}`).join('; '))
    return out.join('\n')
  }

  log(`outline (${o.client.name})`)
  const outline = await o.client.complete(OUTLINE_SYSTEM, `Topic: ${o.topic}\nLanguage: ${LANG_NAMES[lang] ?? lang}\nTarget length: ${seconds} seconds (${Math.round(seconds / 10)} scenes at most)\nAudience: ${o.audience ?? 'a general audience, curious adults with no special background'}${o.tone ? `\nTone: ${o.tone}` : ''}`)

  let feedback = '', last = ''
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    log(`emit attempt ${attempt}`)
    const user = `Outline:\n${outline}\n\nLanguage code: ${lang}\n${feedback ? `\nYour previous output had problems, fix them:\n${feedback}\nPrevious output:\n${last}` : ''}`
    last = await o.client.complete(EMIT_SYSTEM(JSON.stringify(schema)), user, { json: true, temperature: attempt === 1 ? 0.4 : 0.2 })
    let data: any
    try { data = JSON.parse(stripFences(last)) } catch (e) { feedback = `not valid JSON: ${(e as Error).message}`; continue }
    // Structural sanity before touching anything: null, arrays, {"scenes":{}} and scenes that are not objects all get feedback, not a crash.
    if (!data || typeof data !== 'object' || Array.isArray(data)) { feedback = 'top level must be a JSON object with "meta" and "scenes"'; continue }
    if (!Array.isArray(data.scenes) || !data.scenes.length) { feedback = '"scenes" must be a non-empty array of scene objects'; continue }
    if (data.scenes.some((x: any) => !x || typeof x !== 'object' || Array.isArray(x))) { feedback = 'every entry of "scenes" must be an object with a "kind"'; continue }
    data.meta = { ...DEFAULT_META, ...(data.meta && typeof data.meta === 'object' && !Array.isArray(data.meta) ? data.meta : {}), lang }
    for (const s of data.scenes) { delete s.line; if (s.kind === 'code' && !s.highlight) s.highlight = [] }
    if (!validate(data)) { feedback = 'schema errors:\n' + explain(data); log(feedback.split('\n').slice(0, 3).join(' | ')); continue }
    // Round-trip through the real parser and solver: the printed file is the artifact.
    const source = print(data as Document)
    try {
      const doc = parseDocument(source)
      layoutAll(doc.scenes, skiaMeasurer, doc.meta)
      return { source, doc, outline, attempts: attempt }
    } catch (e) {
      if (e instanceof LayoutError || (e as Error).name === 'DslError') { feedback = `compile error: ${(e as Error).message}`; continue }
      throw e
    }
  }
  const dump = path.join(process.cwd(), '.explain-last-attempt.json')
  try { await writeFile(dump, last) } catch {}
  throw new Error(`could not produce a compilable document after ${maxAttempts} attempts. Last problem: ${feedback}\n(last model output saved to ${dump})`)
}

const stripFences = (s: string) => s.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '')
