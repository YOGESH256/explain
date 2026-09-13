import { readFile } from 'node:fs/promises'
import { parseDocument } from '../core/dsl.js'
import { layoutAll, setLayoutHost } from '../core/layout.js'
import { iconDataUri } from '../core/icons-node.js'
import { texToSvg } from '../core/math-node.js'
import { IMAGES, imageSources } from '../core/draw.js'
import { loadImage } from 'skia-canvas'
import path from 'node:path'
import { skiaMeasurer } from '../core/measure-node.js'
import { checkAll } from '../core/verify.js'
import { planTransitions, type TransitionWarning } from '../core/transitions.js'
import type { Document, ResolvedScene } from '../core/types.js'
import { extractParams, applyParams } from '../targets/params.js'
import { langMeasurer, localizeFonts } from '../tts/index.js'
import { formatError } from './errors.js'

export type Compiled =
  | { doc: Document; scenes: ResolvedScene[]; check: ReturnType<typeof checkAll>; /** original text, with param lines and {tokens} (explorable mode) */ source: string; warnings: TransitionWarning[] }
  | { error: string }

/** Read, substitute default params, parse, lay out (script-aware fonts) and verify. User errors come back formatted, never thrown. */
export async function compile(file: string, fps = 30): Promise<Compiled> {
  let source: string
  try { source = await readFile(file, 'utf8') } catch { return { error: `${file}: cannot read file` } }
  const src = applyParams(source, Object.fromEntries(extractParams(source).map((p) => [p.name, p.value])))
  try {
    const doc = parseDocument(src)
    // Resolve `image:` paths relative to the .explain file and read their natural size so layout can keep the aspect.
    const base = path.dirname(path.resolve(file))
    for (const sc of doc.scenes) if (sc.kind === 'image' && !/^(data:|https?:)/.test(sc.src)) sc.src = path.resolve(base, sc.src)
    const sizes = new Map<string, { w: number; h: number }>()
    for (const sc of doc.scenes) if (sc.kind === 'image' && !sizes.has(sc.src)) {
      try { const img = await loadImage(sc.src); sizes.set(sc.src, { w: img.width, h: img.height }); IMAGES.set(sc.src, img) } catch {}
    }
    setLayoutHost({ icons: iconDataUri, imageSize: (src) => sizes.get(src), math: texToSvg })
    const scenes = localizeFonts(layoutAll(doc.scenes, langMeasurer(skiaMeasurer), doc.meta))
    for (const src of imageSources(scenes)) if (!IMAGES.has(src)) { try { IMAGES.set(src, await loadImage(src)) } catch {} }
    const warnings = planTransitions(scenes, doc.meta, doc.scenes.map((sc) => sc.transition))
    const check = checkAll(scenes, fps)
    if (check.violations.length) {
      const v = check.violations[0]
      return { error: `${file}: verifier found ${check.violations.length} bad frames (this is a compiler bug, please report): scene ${v.scene} t=${v.t.toFixed(2)} ${v.msgs.join('; ')}` }
    }
    return { doc, scenes, check, source, warnings }
  } catch (e) {
    const msg = formatError(e, file, src)
    if (msg) return { error: msg }
    throw e
  }
}

export const total = (scenes: ResolvedScene[]) => scenes.reduce((a, s) => a + s.dur, 0)
