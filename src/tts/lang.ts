// Script detection and language-aware fonts. The helpers live in core/measure.ts (no Node imports) so layout
// can use them for the document `lang:` header; re-exported here to keep E's API.
import type { Measurer } from '../core/measure.js'
import type { ResolvedScene } from '../core/types.js'
import { fontStack } from '../core/measure.js'
export { scriptOf, fontStack, SCRIPT_FONTS, type Script } from '../core/measure.js'

/** Wrap any Measurer so every measurement uses the script-aware family list. Forwards textMetrics. */
export function langMeasurer(base: Measurer): Measurer {
  return {
    textWidth: (text, family, weight, size) => base.textWidth(text, fontStack(family, text), weight, size),
    textMetrics: base.textMetrics ? (text, family, weight, size) => base.textMetrics!(text, fontStack(family, text), weight, size) : undefined,
  }
}

/** Rewrite `font` on text elements to the same family list the measurer used. Mutates and returns scenes. */
export function localizeFonts<T extends ResolvedScene>(scenes: T[]): T[] {
  for (const s of scenes) for (const e of s.elems) if (e.type === 'text') e.font = fontStack(e.font, e.lines.join(' '))
  return scenes
}
