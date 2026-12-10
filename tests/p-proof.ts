// The layout claim as a measurement. Generates random scripts over every scene kind, frame shape and style, compiles
// each the way the build does, and counts: compiled, refused with a layout error, broken frames, crashes.
// A script may be refused; a script that compiles may not have one bad frame.
//
//   npx tsx tests/p-proof.ts 1000        # 1000 scripts, seed 1
//   npx tsx tests/p-proof.ts 1000 7      # another seed
import { pathToFileURL } from 'node:url'
import { parseDocument, DslError } from '../src/core/dsl.js'
import { layoutAll, setLayoutHost, LayoutError } from '../src/core/layout.js'
import { skiaMeasurer } from '../src/core/measure-node.js'
import { checkAll } from '../src/core/verify.js'
import { iconDataUri } from '../src/core/icons-node.js'
import { texToSvg } from '../src/core/math-node.js'
import { planTransitions } from '../src/core/transitions.js'
import { langMeasurer, localizeFonts } from '../src/tts/lang.js'

export interface Proof {
  scripts: number; scenes: number; compiled: number; refused: number; rejectedByParser: number
  frames: number; brokenFrames: number; crashes: number; failures: string[]
}

// Short words, long unbreakable words, wide glyphs, Devanagari, accents, digits and punctuation.
const WORDS = ['DNS', 'resolver', 'cache', 'a', 'Supercalifragilistic', 'server', 'the', 'network', 'packet', 'लुकअप', 'तेज़', 'x', 'WWWWWWWW',
  'database', 'API', 'latency', 'é', '42', 'Zahlungsabwicklung', 'Kontoverifizierung', 'भुगतान', 'load', 'balancer', 'Q']

export function proof(count: number, seed = 1): Proof {
  let state = seed >>> 0
  const rnd = () => (state = (state * 1664525 + 1013904223) >>> 0) / 2 ** 32
  const pick = <T>(xs: T[]): T => xs[Math.floor(rnd() * xs.length)]
  const n = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1))
  const text = (most: number) => Array.from({ length: n(1, most) }, () => pick(WORDS)).join(' ')
  const rows = (a: number, b: number, row: (i: number) => string) => Array.from({ length: n(a, b) }, (_, i) => `  - ${row(i)}\n`).join('')
  const flow = () => { const names = Array.from({ length: n(2, 9) }, (_, i) => `${text(3)} ${i}`); return { names, src: `flow: ${names.join(' -> ')}\n${rnd() < 0.4 ? `  title: ${text(6)}\n` : ''}` } }
  const block = (): string => {
    switch (pick(['title', 'flow', 'zoom', 'compare', 'callout', 'list', 'equation', 'timeline', 'steps', 'grid', 'code', 'table', 'quote', 'chart', 'number', 'beat', 'tree', 'cells', 'slate', 'reveal', 'dialogue'])) {
      case 'title': return `title: ${text(8)}\n  sub: ${text(10)}\n`
      case 'flow': return flow().src
      case 'zoom': { const f = flow(); return `${f.src}\nzoom: ${pick(f.names)}\n  note: ${text(12)}\n` }
      case 'compare': return `compare: ${text(3)} | ${text(3)}\n` + rows(1, 6, () => `${text(5)} | ${text(5)}`)
      case 'callout': return `callout: ${text(25)}\n`
      case 'list': return `list: ${text(5)}\n` + rows(1, 7, () => text(10))
      case 'equation': return `equation: ${pick(['E = mc^2', '\\frac{a}{b}', '\\sum_{i=1}^{n} x_i^2 + \\int_0^1 f(x)\\,dx'])}\n`
      case 'timeline': return `timeline: ${text(4)}\n` + rows(2, 7, (i) => `${1990 + i} | ${text(6)}`)
      case 'steps': return `steps: ${text(4)}\n` + rows(1, 6, () => `${text(3)} | ${text(8)}`)
      case 'grid': return `grid: ${text(3)}\n` + rows(2, 6, () => `${text(3)} | ${text(8)}`)
      case 'code': return `code: ${text(3)}\n` + rows(1, 14, () => text(6))
      case 'table': { const cols = n(2, 4); return `table: ${text(3)}\n` + rows(2, 6, () => Array.from({ length: cols }, () => text(3)).join(' | ')) }
      case 'quote': return `quote: ${text(30)}\n  by: ${text(3)}\n`
      case 'chart': return `chart: ${pick(['bar', 'line', 'pie'])}\n  title: ${text(5)}\n` + rows(2, 8, () => `${text(2)} | ${n(0, 1000)}`)
      case 'number': return `number: ${n(1, 99999)} ${text(3)}\n  label: ${text(8)}\n`
      case 'beat': return `beat: ${text(2)}\n`
      case 'tree': return `tree: ${text(3)}\n  - ${text(2)}\n` + Array.from({ length: n(1, 4) }, () => `    - ${text(2)}\n` + (rnd() < 0.5 ? `      - ${text(2)}\n      - ${text(2)}\n` : '')).join('')
      case 'cells': return `cells: ${pick(['array', 'stack'])}\n` + rows(1, 10, () => text(2))
      case 'slate': return `slate: ${text(6)}\n  sub: ${text(5)}\n`
      case 'reveal': return `reveal: ${text(4)}\n`
      default: return `dialogue: ${text(3)}\n` + rows(2, 6, (i) => `${i % 2 ? 'B' : 'A'}: ${text(12)}`)
    }
  }
  const header = () => [pick(['', 'theme: light\n']), pick(['', 'aspect: 9:16\n', 'aspect: 1:1\n', 'aspect: 2.39:1\n']), pick(['', 'style: chalk\n', 'style: kids\n', 'style: neon\n', 'style: paper\n']),
    pick(['', 'camera: push\n', 'camera: breathe\n']), pick(['', 'transitions: morph\n', 'transitions: pan\n']), pick(['', 'composition: centered\n']), pick(['', 'icons: off\n'])].join('')

  setLayoutHost({ icons: iconDataUri, math: texToSvg })
  const r: Proof = { scripts: count, scenes: 0, compiled: 0, refused: 0, rejectedByParser: 0, frames: 0, brokenFrames: 0, crashes: 0, failures: [] }
  const fail = (what: string, src: string) => { if (r.failures.length < 5) r.failures.push(`${what}\n${src}`) }
  for (let i = 0; i < count; i++) {
    const src = header() + '\n' + Array.from({ length: n(1, 4) }, block).join('\n')
    try {
      const doc = parseDocument(src)
      const scenes = localizeFonts(layoutAll(doc.scenes, langMeasurer(skiaMeasurer), doc.meta))
      planTransitions(scenes, doc.meta, doc.scenes.map((s) => s.transition))
      const check = checkAll(scenes, 30)
      r.scenes += scenes.length; r.frames += check.frames; r.brokenFrames += check.violations.length
      if (check.violations.length) fail(`broken frame: ${JSON.stringify(check.firstViolation)}`, src); else r.compiled++
    } catch (e) {
      if (e instanceof LayoutError) r.refused++
      else if (e instanceof DslError) { r.rejectedByParser++; fail(`the generator wrote an invalid script: ${e.message}`, src) }
      else { r.crashes++; fail(`crash: ${e instanceof Error ? e.stack ?? e.message : String(e)}`, src) }
    }
  }
  return r
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const count = Number(process.argv[2] ?? 1000), seed = Number(process.argv[3] ?? 1), t0 = performance.now(), r = proof(count, seed)
  const num = (x: number) => x.toLocaleString('en-US')
  console.log(`${num(r.scripts)} random scripts (seed ${seed}), ${num(r.scenes)} scenes, ${((performance.now() - t0) / 1000).toFixed(1)} s`)
  console.log(`  compiled                    ${num(r.compiled)}`)
  console.log(`  refused with a layout error ${num(r.refused)}`)
  console.log(`  frames checked              ${num(r.frames)}`)
  console.log(`  broken frames               ${num(r.brokenFrames)}`)
  console.log(`  crashes                     ${num(r.crashes)}`)
  if (r.rejectedByParser) console.log(`  invalid scripts generated   ${num(r.rejectedByParser)}`)
  for (const f of r.failures) console.log('----\n' + f)
  process.exit(r.brokenFrames || r.crashes ? 1 : 0)
}
