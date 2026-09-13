// Explorable-mode parameters. Pure: shared by the Node target (web.ts) and the browser player.

export interface ParamDef { name: string; value: number; min: number; max: number; step: number }

/**
 * Parameter lines: `param: n = 3 [2..6] step 1` (native, needs the parser to accept a `param` header)
 * or `#param n = 3 [2..6] step 1` (comment form, ignored by the parser). Both forms are collected here.
 */
export function extractParams(src: string): ParamDef[] {
  const out: ParamDef[] = []
  for (const line of src.split(/\r?\n/)) {
    const m = line.match(/^(?:#\s*param\s+|param:\s*)([A-Za-z_]\w*)\s*=\s*(-?[\d.]+)\s*\[\s*(-?[\d.]+)\s*\.\.\s*(-?[\d.]+)\s*\](?:\s*step\s+([\d.]+))?/)
    if (!m) continue
    const [, name, v, lo, hi, st] = m
    const min = Math.min(+lo, +hi), max = Math.max(+lo, +hi)
    out.push({ name, value: Math.min(max, Math.max(min, +v)), min, max, step: st ? +st : Number.isInteger(+v) && Number.isInteger(min) && Number.isInteger(max) ? 1 : (max - min) / 100 })
  }
  return out
}

/** Drop param lines and substitute `{name}` tokens. Unknown tokens are left as is. */
export function applyParams(src: string, values: Record<string, number>): string {
  return src.split(/\r?\n/)
    .filter((l) => !/^(?:#\s*param\s+|param:\s*)[A-Za-z_]\w*\s*=/.test(l))
    .map((l) => l.replace(/\{([A-Za-z_]\w*)\}/g, (all, k) => (k in values ? fmt(values[k]) : all)))
    .join('\n')
}
const fmt = (v: number) => (Number.isInteger(v) ? String(v) : String(+v.toFixed(3)))

