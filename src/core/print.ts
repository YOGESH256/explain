import type { Document, Scene } from './types.js'
import { DEFAULT_META } from './types.js'

const q = (s: string) => (/[#|]|^\s|\s$/.test(s) ? JSON.stringify(s) : s)
const item = (s: string) => `  - ${s}`

/** Print a Document back to .explain text. parse(print(doc)) yields the same scenes (modulo line numbers). */
export function print(doc: Document): string {
  const out: string[] = []
  const m = doc.meta
  if (m.theme !== DEFAULT_META.theme) out.push(`theme: ${m.theme}`)
  if (m.aspect !== DEFAULT_META.aspect) out.push(`aspect: ${m.aspect}`)
  for (const k of ['lang', 'voice', 'font'] as const) if (m[k]) out.push(`${k}: ${m[k]}`)
  if (m.background) out.push(`background: ${m.background}`)
  if (m.icons === false) out.push('icons: off')
  if (m.transitions) out.push(`transitions: ${m.transitions}`)
  if (m.style) out.push(`style: ${m.style}`)
  if (m.accent) out.push(`accent: ${m.accent}`)
  if (m.composition) out.push(`composition: ${m.composition}`)
  if (m.camera) out.push(`camera: ${m.camera}`)
  if (m.look) out.push(`look: ${m.look}`)
  if (m.focus) out.push(`focus: ${m.focus}`)
  if (m.music) out.push(`music: ${m.music}`)
  if (m.sfx === false) out.push('sfx: off')
  if (m.voices) out.push(`voices: ${Object.entries(m.voices).map(([k, v]) => `${k}=${v}`).join(', ')}`)
  for (const pdef of m.params ?? []) out.push(`param: ${pdef}`)
  if (out.length) out.push('')
  for (const s of doc.scenes) { out.push(...printScene(s), '') }
  return out.join('\n')
}

function printScene(s: Scene): string[] {
  const L: string[] = []
  const prop = (k: string, v: string | number | undefined) => { if (v !== undefined && v !== '') L.push(`  ${k}: ${typeof v === 'string' ? q(v) : v}`) }
  const saysOf = (i: number) => { const xs = s.segments?.filter((x) => x.item === i) ?? []; return xs.length ? joinPauses(xs) : undefined }
  const it = (i: number, text: string) => { const sy = saysOf(i); return item(sy ? `${text} :: ${sy}` : text) }
  const joinPauses = (xs: { text: string; pauseBefore?: number }[]) => xs.map((x, i) => (i && x.pauseBefore ? '... ' : '') + x.text.replace(/\.$/, (m) => (xs[i + 1]?.pauseBefore ? '' : m))).join(' ')
  const intro = s.segments ? (s.segments.some((x) => x.item === undefined) ? joinPauses(s.segments.filter((x) => x.item === undefined)) : undefined) : s.say
  switch (s.kind) {
    case 'title': L.push(`title: ${q(s.text)}`); prop('sub', s.sub); break
    case 'flow': L.push(`flow: ${s.nodes.join(' -> ')}`); prop('title', s.title); s.nodes.forEach((n, i) => { const sy = saysOf(i) ?? s.nodeSay?.[i]; if (sy) L.push(item(`${n} :: ${sy}`)) }); break
    case 'zoom': L.push(`zoom: ${q(s.target)}`); prop('note', s.note); break
    case 'compare': L.push(`compare: ${s.left} | ${s.right}`); s.rows.forEach(([a, b], i) => L.push(it(i, `${a} | ${b}`))); break
    case 'callout': L.push(`callout: ${q(s.text)}`); prop('title', s.title); break
    case 'list': L.push(`list: ${q(s.title)}`); s.items.forEach((x, i) => L.push(it(i, x))); break
    case 'equation': L.push(`equation: ${q(s.expr)}`); prop('caption', s.caption); break
    case 'timeline': L.push(`timeline: ${s.title ? q(s.title) : ''}`.trimEnd()); s.events.forEach((e, i) => L.push(it(i, `${e.when} | ${e.label}`))); break
    case 'steps': L.push(`steps: ${s.title ? q(s.title) : ''}`.trimEnd()); s.items.forEach((x, i) => L.push(it(i, x.body ? `${x.title} | ${x.body}` : x.title))); break
    case 'grid': L.push(`grid: ${s.title ? q(s.title) : ''}`.trimEnd()); s.cards.forEach((x, i) => L.push(it(i, x.body ? `${x.title} | ${x.body}` : x.title))); break
    case 'code': {
      L.push(`code: ${s.title ? q(s.title) : ''}`.trimEnd()); prop('lang', s.lang)
      if (s.highlight.length) prop('highlight', ranges(s.highlight))
      for (const ln of s.lines) L.push(ln === '' ? '  -' : `  - ${ln}`); break
    }
    case 'table': L.push(`table: ${s.title ? q(s.title) : ''}`.trimEnd()); [s.header, ...s.rows].forEach((r, i) => L.push(it(i, r.join(' | ')))); break
    case 'quote': L.push(`quote: ${q(s.text)}`); prop('by', s.by); break
    case 'image': L.push(`image: ${s.src}`); prop('title', s.title); prop('caption', s.caption); break
    case 'chart': L.push(`chart: ${s.chart}`); prop('title', s.title); prop('unit', s.unit); prop('max', s.max); s.data.forEach((d, i) => L.push(it(i, `${d.label} | ${d.value}`))); break
    case 'number': L.push(`number: ${[s.prefix, s.value.toFixed(s.decimals ?? 0), s.suffix].filter(Boolean).join(' ')}`); prop('from', s.from); prop('label', s.label); prop('over', s.over); break
    case 'beat': L.push(`beat: ${q(s.text)}`); break
    case 'slate': L.push(`slate: ${q(s.text)}`); prop('sub', s.sub); break
    case 'reveal': L.push(`reveal: ${q(s.text)}`); prop('sub', s.sub); break
    case 'dialogue': L.push(`dialogue: ${s.title ? q(s.title) : ''}`.trimEnd()); s.lines.forEach((l) => L.push(item(`${l.speaker}: ${l.text}`))); break
    case 'tree': L.push(`tree: ${s.title ? q(s.title) : ''}`.trimEnd()); s.nodes.forEach((n, i) => L.push(`${'  '.repeat(n.depth + 1)}- ${saysOf(i) ? `${n.label} :: ${saysOf(i)}` : n.label}`)); break
    case 'cells': L.push(`cells: ${s.layout}`); prop('title', s.title); if (s.highlight.length) prop('highlight', ranges(s.highlight)); if (!s.indexed) prop('index', 'off'); s.values.forEach((v, i) => L.push(it(i, v))); break
  }
  if (s.transition) prop('transition', s.transition.duration ? `${s.transition.kind} ${s.transition.duration}` : s.transition.kind)
  prop('say', intro); prop('dur', s.dur)
  return L
}

function ranges(ns: number[]): string {
  const xs = [...new Set(ns)].sort((a, b) => a - b), out: string[] = []
  for (let i = 0; i < xs.length;) { let j = i; while (j + 1 < xs.length && xs[j + 1] === xs[j] + 1) j++; out.push(j > i ? `${xs[i]}-${xs[j]}` : `${xs[i]}`); i = j + 1 }
  return out.join(',')
}
