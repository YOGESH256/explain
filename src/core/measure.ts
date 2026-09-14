export const SANS = 'Inter, "Helvetica Neue", Helvetica, Arial, sans-serif'
export const MONO = '"JetBrains Mono", Menlo, "SF Mono", monospace'
export const LINE_HEIGHT = 1.25 // keep in sync with draw.ts

/** Font metrics in px at `size`: em-box ascent/descent and actual ink ascent/descent, all measured from the alphabetic baseline. */
export interface TextMetrics { fontAscent: number; fontDescent: number; inkAscent: number; inkDescent: number }

/** Text measurement backend. Node uses skia-canvas; the browser player uses an HTML canvas. */
export interface Measurer {
  textWidth(text: string, family: string, weight: string, size: number): number
  /** Optional (additive). When present, layout grows text boxes so ink never leaves them (descenders, Indic matras). */
  textMetrics?(text: string, family: string, weight: string, size: number): TextMetrics
}

// ---------- scripts and fonts (no Node imports: bundled into the browser player) ----------
export type Script = 'latin' | 'devanagari' | 'bengali' | 'gurmukhi' | 'gujarati' | 'tamil' | 'telugu' | 'kannada' | 'malayalam'
const RANGES: [Script, RegExp][] = [
  ['devanagari', /[\u0900-\u097F\uA8E0-\uA8FF]/], ['bengali', /[\u0980-\u09FF]/], ['gurmukhi', /[\u0A00-\u0A7F]/], ['gujarati', /[\u0A80-\u0AFF]/],
  ['tamil', /[\u0B80-\u0BFF]/], ['telugu', /[\u0C00-\u0C7F]/], ['kannada', /[\u0C80-\u0CFF]/], ['malayalam', /[\u0D00-\u0D7F]/],
]
/** Dominant non-Latin script of a string (first one found), else 'latin'. */
export function scriptOf(text: string): Script { for (const [s, re] of RANGES) if (re.test(text)) return s; return 'latin' }
/** BCP-47 language tag → script, for the document `lang:` header. */
export function scriptOfLang(lang: string | undefined): Script {
  const l = (lang ?? '').toLowerCase().split('-')[0]
  return ({ hi: 'devanagari', mr: 'devanagari', ne: 'devanagari', sa: 'devanagari', bn: 'bengali', pa: 'gurmukhi', gu: 'gujarati', ta: 'tamil', te: 'telugu', kn: 'kannada', ml: 'malayalam' } as Record<string, Script>)[l] ?? 'latin'
}
/** Faces that ship with macOS, with the Noto name as the Linux/Windows fallback. */
export const SCRIPT_FONTS: Record<Exclude<Script, 'latin'>, string> = {
  devanagari: '"Kohinoor Devanagari", "Devanagari Sangam MN", "Noto Sans Devanagari"',
  bengali: '"Kohinoor Bangla", "Bangla Sangam MN", "Noto Sans Bengali"',
  gurmukhi: '"Gurmukhi MN", "Noto Sans Gurmukhi"',
  gujarati: '"Kohinoor Gujarati", "Gujarati Sangam MN", "Noto Sans Gujarati"',
  tamil: '"Tamil Sangam MN", "Noto Sans Tamil"',
  telugu: '"Kohinoor Telugu", "Telugu Sangam MN", "Noto Sans Telugu"',
  kannada: '"Kannada Sangam MN", "Noto Sans Kannada"',
  malayalam: '"Malayalam Sangam MN", "Noto Sans Malayalam"',
}
/** Family list for text in `script`: document family first (Latin glyphs keep their face), then a named face for the script. */
export function fontStackFor(family: string, script: Script): string {
  if (script === 'latin') return family
  const extra = SCRIPT_FONTS[script]
  if (family.includes(extra)) return family
  const i = family.lastIndexOf(',')
  const generic = i >= 0 ? family.slice(i + 1).trim() : ''
  return /^(sans-serif|serif|monospace|system-ui)$/.test(generic) ? `${family.slice(0, i)}, ${extra}, ${generic}` : `${family}, ${extra}`
}
/** Family list for `text`, by its own script. */
export function fontStack(family: string, text: string): string { return fontStackFor(family, scriptOf(text)) }

export function fontStr(weight: string, size: number, family: string) { return `${weight} ${size}px ${family}` }

/** Greedy word wrap at a fixed size. */
export function wrap(m: Measurer, text: string, family: string, weight: string, size: number, maxW: number): string[] {
  const words = text.split(/\s+/).filter(Boolean)
  const lines: string[] = []
  let cur = ''
  for (const w of words) {
    const cand = cur ? cur + ' ' + w : w
    if (m.textWidth(cand, family, weight, size) <= maxW || !cur) cur = cand
    else { lines.push(cur); cur = w }
  }
  if (cur) lines.push(cur)
  return lines.length ? lines : ['']
}

/** Measurer over any CanvasRenderingContext2D-like object (skia-canvas or browser). */
export function canvasMeasurer(ctx: { font: string; measureText(t: string): { width: number; fontBoundingBoxAscent?: number; fontBoundingBoxDescent?: number; actualBoundingBoxAscent?: number; actualBoundingBoxDescent?: number } }): Measurer {
  return {
    textWidth(text, family, weight, size) { ctx.font = fontStr(weight, size, family); return ctx.measureText(text).width },
    textMetrics(text, family, weight, size) {
      ctx.font = fontStr(weight, size, family)
      const m = ctx.measureText(text)
      return { fontAscent: m.fontBoundingBoxAscent ?? size * 0.8, fontDescent: m.fontBoundingBoxDescent ?? size * 0.2, inkAscent: m.actualBoundingBoxAscent ?? size * 0.8, inkDescent: m.actualBoundingBoxDescent ?? size * 0.2 }
    },
  }
}
