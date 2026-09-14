import { createRequire } from 'node:module'
import path from 'node:path'
import { readFileSync } from 'node:fs'
import { FontLibrary } from 'skia-canvas'
import { FONT_FILES } from './fonts.js'
const require = createRequire(import.meta.url)

let done = false
/** Register the bundled fonts with skia once. Safe to call repeatedly. */
export function registerFonts() {
  if (done) return
  done = true
  const byFamily = new Map<string, string[]>()
  for (const f of FONT_FILES) {
    try { const p = path.join(path.dirname(require.resolve(`${f.pkg}/package.json`)), 'files', f.file); byFamily.set(f.family, [...(byFamily.get(f.family) ?? []), p]) } catch {}
  }
  for (const [family, files] of byFamily) { try { FontLibrary.use(family, files) } catch {} }
}
/** @font-face CSS with the fonts inlined as base64 (for the single-file web player). */
export function fontFaceCss(): string {
  return FONT_FILES.map((f) => {
    try {
      const p = path.join(path.dirname(require.resolve(`${f.pkg}/package.json`)), 'files', f.file)
      return `@font-face{font-family:"${f.family}";font-weight:${f.weight};font-style:${f.style};font-display:block;src:url(data:font/woff2;base64,${readFileSync(p).toString('base64')}) format("woff2")}`
    } catch { return '' }
  }).join('\n')
}
