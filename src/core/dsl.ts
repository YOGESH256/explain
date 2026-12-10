import type { Scene, Document, DocMeta, Segment, TransitionKind } from './types.js'
import { STYLES, ACCENTS } from './types.js'
import { DEFAULT_META, ASPECTS } from './types.js'
import { stripIcon } from './icons.js'

const SCENE_KINDS = new Set(['title', 'compare', 'flow', 'zoom', 'callout', 'list', 'equation', 'timeline', 'steps', 'grid', 'code', 'table', 'quote', 'image', 'chart', 'number', 'beat', 'tree', 'cells', 'slate', 'reveal', 'dialogue'])
const HEADER_KEYS = new Set(['theme', 'aspect', 'lang', 'voice', 'font', 'param', 'background', 'icons', 'transitions', 'style', 'camera', 'look', 'focus', 'music', 'sfx', 'voices', 'composition', 'accent'])

/** How a flow node is referred to by name: without its `@icon`, case and outer spaces ignored. */
const nodeName = (label: string) => stripIcon(label.trim()).trim().toLowerCase()

export class DslError extends Error {
  constructor(public line: number, msg: string) { super(`line ${line}: ${msg}`) }
}

function unq(s: string): string {
  s = s.trim()
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) return s.slice(1, -1)
  return s
}
const splitBar = (s: string) => s.split('|').map(unq)
/** Split narration at ` ... ` into segments with a pause before each continuation. */
function withPauses(segs: Segment[]): Segment[] {
  const out: Segment[] = []
  for (const sg of segs) {
    const parts = sg.text.split(/\s*\.\.\.\s*/).filter(Boolean)
    parts.forEach((t, i) => out.push({ ...sg, text: i < parts.length - 1 ? t + '.' : t, pauseBefore: i ? 0.7 : sg.pauseBefore }))
  }
  return out
}
function parseTransition(v: string, ln: number): { kind: TransitionKind; duration?: number } {
  const m = v.trim().match(/^(cut|morph|pan)(?:\s+([\d.]+)s?)?$/)
  if (!m) throw new DslError(ln, 'transition must be cut, morph or pan, optionally with seconds: "morph 1.2"')
  return { kind: m[1] as TransitionKind, duration: m[2] ? parseFloat(m[2]) : undefined }
}
/** `- text :: spoken sentence` → [text, spoken]. */
const splitSay = (s: string): [string, string | undefined] => { const i = s.indexOf('::'); return i < 0 ? [s, undefined] : [s.slice(0, i).trim(), unq(s.slice(i + 2))] }

/** Parse a .explain file: optional header lines (theme, aspect, lang, voice, font), then one block per scene. */
export function parseDocument(src: string): Document {
  type Raw = { kind: string; head: string; props: Record<string, string>; propLines: Record<string, number>; items: string[]; depths: number[]; line: number }
  const meta: DocMeta = { ...DEFAULT_META }
  let cur: Raw | null = null
  const raws: Raw[] = []
  src.split(/\r?\n/).forEach((rawLine, i) => {
    const ln = i + 1
    const verbatim = cur?.kind === 'code' && /^\s/.test(rawLine) // code items keep '#' and inner spacing
    // A comment is a `#` that stands alone: after a space and followed by a space or the line end. `#42`, `#general`
    // and `#ff8800` are text.
    const line = verbatim ? rawLine : rawLine.replace(/\s+#(?:\s.*)?$/, '')
    if (!line.trim() || (!verbatim && line.trim().startsWith('#'))) return
    const indented = /^\s/.test(line)
    if (!indented) {
      const t = line.trim()
      const m = t.match(/^([a-z]+):\s*(.*)$/)
      if (!m) throw new DslError(ln, `expected "<kind>: ..." got "${t}"`)
      if (HEADER_KEYS.has(m[1])) {
        if (raws.length) throw new DslError(ln, `header "${m[1]}" must come before the first block`)
        setMeta(meta, m[1], unq(m[2]), ln); return
      }
      if (!SCENE_KINDS.has(m[1])) throw new DslError(ln, `unknown block "${m[1]}" (known: ${[...SCENE_KINDS].join(', ')})`)
      cur = { kind: m[1], head: m[2], props: {}, propLines: {}, items: [], depths: [], line: ln }
      raws.push(cur)
    } else {
      if (!cur) throw new DslError(ln, 'indented line before any block')
      const t = verbatim ? line.replace(/^\s{2}/, '') : line.trim()
      const indent = line.match(/^\s*/)![0].length
      if (t === '-') { cur.items.push(''); cur.depths.push(indent) }
      else if (t.startsWith('- ')) { cur.items.push(t.slice(2)); cur.depths.push(indent) }
      else {
        const m = t.trim().match(/^([a-z]+):\s*(.*)$/)
        if (!m) throw new DslError(ln, `expected "key: value" or "- item"`)
        cur.props[m[1]] = m[2]; cur.propLines[m[1]] = ln
      }
    }
  })

  const scenes: Scene[] = []
  for (const r of raws) {
    // Per-item narration: strip `:: ...` from items (not in code blocks) and collect segments in item order.
    const itemSay: (string | undefined)[] = []
    if (r.kind !== 'code') r.items = r.items.map((it, i) => { const [t, sy] = splitSay(it); itemSay[i] = sy; return t })
    const intro = r.props.say ? unq(r.props.say) : undefined
    const segments: Segment[] = []
    if (intro) segments.push({ text: intro })
    itemSay.forEach((sy, i) => { if (sy) segments.push({ text: sy, item: i }) })
    const paused = withPauses(segments)
    const say = paused.length ? paused.map((x) => x.text).join(' ') : undefined
    /** A numeric property (`4`, `4.5`, `3s`, `1,000`), or a syntax error on the property's own line. */
    const num = (k: string, positive = false): number | undefined => {
      const raw = r.props[k]
      if (!raw) return undefined
      const m = unq(raw).replace(/,/g, '').match(/^([-+]?(?:\d+\.?\d*|\.\d+))\s*s?$/), v = m ? parseFloat(m[1]) : NaN
      if (!Number.isFinite(v) || (positive && v <= 0)) throw new DslError(r.propLines[k] ?? r.line, `${k} must be a ${positive ? 'positive ' : ''}number, got "${raw}"`)
      return v
    }
    const base = { line: r.line, say, segments: paused.length > 1 || paused.some((x) => x.item !== undefined) ? paused : undefined, dur: num('dur', true),
      transition: r.props.transition ? parseTransition(r.props.transition, r.line) : undefined }
    const opt = (k: string) => (r.props[k] !== undefined ? unq(r.props[k]) : undefined)
    switch (r.kind) {
      case 'title': scenes.push({ kind: 'title', text: unq(r.head), sub: opt('sub'), ...base }); break
      case 'compare': {
        const [left, right] = splitBar(r.head)
        if (!left || !right) throw new DslError(r.line, 'compare needs "A | B"')
        const rows = r.items.map((it) => { const [a, b] = splitBar(it); return [a ?? '', b ?? ''] as [string, string] })
        scenes.push({ kind: 'compare', left, right, rows, ...base }); break
      }
      case 'flow': {
        const nodes = r.head.split('->').map(unq).filter(Boolean)
        if (nodes.length < 2) throw new DslError(r.line, 'flow needs "a -> b"')
        // items name nodes: "- Node :: what to say while it is highlighted"
        const nodeSay: (string | null)[] = nodes.map(() => null)
        const segs: Segment[] = intro ? [{ text: intro }] : []
        r.items.forEach((it, i) => {
          const k = nodes.findIndex((n) => nodeName(n) === nodeName(it))
          if (k < 0) throw new DslError(r.line, `flow item "${it}" is not one of the nodes (${nodes.map(stripIcon).join(', ')})`)
          if (itemSay[i]) { nodeSay[k] = itemSay[i]; segs.push({ text: itemSay[i]!, item: k }) }
        })
        const psegs = withPauses(segs), fsay = psegs.length ? psegs.map((x) => x.text).join(' ') : undefined
        scenes.push({ kind: 'flow', nodes, title: opt('title'), nodeSay: nodeSay.some(Boolean) ? nodeSay : undefined, ...base, say: fsay, segments: psegs.length > 1 || psegs.some((x) => x.item !== undefined) ? psegs : undefined }); break
      }
      case 'zoom': {
        const target = unq(r.head), prev = scenes.filter((x): x is Extract<Scene, { kind: 'flow' }> => x.kind === 'flow').pop()
        if (!prev) throw new DslError(r.line, '"zoom" needs a "flow" block before it; it zooms into one of that flow\'s nodes')
        if (!prev.nodes.some((n) => nodeName(n) === nodeName(target))) throw new DslError(r.line, `zoom target "${target}" is not a node of the flow before it (${prev.nodes.map(stripIcon).join(', ')})`)
        scenes.push({ kind: 'zoom', target, note: opt('note'), ...base }); break
      }
      case 'callout': scenes.push({ kind: 'callout', text: unq(r.head), title: opt('title'), ...base }); break
      case 'list': scenes.push({ kind: 'list', title: unq(r.head), items: r.items.map(unq), ...base }); break
      case 'equation': scenes.push({ kind: 'equation', expr: unq(r.head), caption: opt('caption'), ...base }); break
      case 'timeline': {
        const events = r.items.map((it) => { const [when, label] = splitBar(it); return { when: when ?? '', label: label ?? '' } })
        if (events.length < 2) throw new DslError(r.line, 'timeline needs at least 2 "- when | label" items')
        scenes.push({ kind: 'timeline', title: r.head ? unq(r.head) : undefined, events, ...base }); break
      }
      case 'steps': {
        if (!r.items.length) throw new DslError(r.line, 'steps needs "- title | body" items')
        scenes.push({ kind: 'steps', title: r.head ? unq(r.head) : undefined, items: r.items.map((it) => { const [title, body] = splitBar(it); return { title, body: body || undefined } }), ...base }); break
      }
      case 'grid': {
        if (r.items.length < 2 || r.items.length > 6) throw new DslError(r.line, 'grid needs 2 to 6 "- title | body" items')
        scenes.push({ kind: 'grid', title: r.head ? unq(r.head) : undefined, cards: r.items.map((it) => { const [title, body] = splitBar(it); return { title, body: body || undefined } }), ...base }); break
      }
      case 'code': {
        if (!r.items.length) throw new DslError(r.line, 'code needs "- line" items')
        const highlight: number[] = []
        for (const part of (r.props.highlight ?? '').split(',').map((x) => x.trim()).filter(Boolean)) {
          const m = part.match(/^(\d+)(?:-(\d+))?$/)
          if (!m) throw new DslError(r.line, `bad highlight "${part}", use "2" or "2-4"`)
          for (let k = +m[1]; k <= +(m[2] ?? m[1]); k++) highlight.push(k)
        }
        scenes.push({ kind: 'code', title: r.head ? unq(r.head) : undefined, lines: r.items, highlight, lang: opt('lang'), ...base }); break
      }
      case 'table': {
        if (r.items.length < 2) throw new DslError(r.line, 'table needs a header item and at least one row')
        const [header, ...rows] = r.items.map(splitBar)
        for (const row of rows) if (row.length !== header.length) throw new DslError(r.line, `table row has ${row.length} cells, header has ${header.length}`)
        scenes.push({ kind: 'table', title: r.head ? unq(r.head) : undefined, header, rows, ...base }); break
      }
      case 'quote': scenes.push({ kind: 'quote', text: unq(r.head), by: opt('by'), ...base }); break
      case 'image': {
        if (!r.head) throw new DslError(r.line, 'image needs a file path or URL')
        scenes.push({ kind: 'image', src: unq(r.head), title: opt('title'), caption: opt('caption'), ...base }); break
      }
      case 'chart': {
        const chart = (unq(r.head) || 'bar') as 'bar' | 'line' | 'pie'
        if (!['bar', 'line', 'pie'].includes(chart)) throw new DslError(r.line, 'chart must be bar, line or pie')
        if (r.items.length < 2 || r.items.length > 12) throw new DslError(r.line, 'chart needs 2 to 12 "- label | value" items')
        const data = r.items.map((it) => { const [label, v] = splitBar(it); const value = parseFloat((v ?? '').replace(/[,%]/g, '')); if (!Number.isFinite(value)) throw new DslError(r.line, `chart value "${v}" is not a number`); return { label, value } })
        if (chart === 'pie' && data.some((d) => d.value < 0)) throw new DslError(r.line, 'pie values must be positive')
        scenes.push({ kind: 'chart', chart, title: opt('title'), unit: opt('unit'), max: num('max', true), data, ...base }); break
      }
      case 'tree': {
        if (r.items.length < 2 || r.items.length > 20) throw new DslError(r.line, 'tree needs 2 to 20 items; indent children by two more spaces')
        const base0 = Math.min(...r.depths)
        const nodes = r.items.map((label, i) => ({ label, depth: Math.max(0, Math.round((r.depths[i] - base0) / 2)) }))
        if (nodes[0].depth !== 0) throw new DslError(r.line, 'the first tree item is the root and must be least indented')
        for (let i = 1; i < nodes.length; i++) if (nodes[i].depth > nodes[i - 1].depth + 1) throw new DslError(r.line, `tree item "${nodes[i].label}" skips a level`)
        if (nodes.filter((n) => n.depth === 0).length > 1) throw new DslError(r.line, 'tree needs exactly one root')
        scenes.push({ kind: 'tree', title: opt('title'), nodes, ...base }); break
      }
      case 'cells': {
        const layout = (unq(r.head) || 'array') as 'array' | 'stack'
        if (!['array', 'stack'].includes(layout)) throw new DslError(r.line, 'cells must be array or stack')
        if (r.items.length < 1 || r.items.length > 16) throw new DslError(r.line, 'cells needs 1 to 16 items')
        const highlight: number[] = []
        for (const part of (r.props.highlight ?? '').split(',').map((x) => x.trim()).filter(Boolean)) {
          const m = part.match(/^(\d+)(?:-(\d+))?$/)
          if (!m) throw new DslError(r.line, `bad highlight "${part}", use "2" or "2-4" (1-based)`)
          for (let k = +m[1]; k <= +(m[2] ?? m[1]); k++) highlight.push(k)
        }
        scenes.push({ kind: 'cells', layout, title: opt('title'), values: r.items, highlight, indexed: r.props.index !== 'off', ...base }); break
      }
      case 'beat': {
        if (!r.head) throw new DslError(r.line, 'beat needs a word or short phrase')
        scenes.push({ kind: 'beat', text: unq(r.head), ...base }); break
      }
      case 'slate': scenes.push({ kind: 'slate', text: unq(r.head), sub: opt('sub'), ...base }); break
      case 'reveal': scenes.push({ kind: 'reveal', text: unq(r.head), sub: opt('sub'), ...base }); break
      case 'dialogue': {
        if (r.items.length < 2) throw new DslError(r.line, 'dialogue needs at least two "- Speaker: line" items')
        const lines = r.items.map((it) => { const m = it.match(/^([^:]{1,24}):\s*(.+)$/); if (!m) throw new DslError(r.line, `dialogue line must be "Speaker: text", got "${it}"`); return { speaker: m[1].trim(), text: unq(m[2]) } })
        // Each line is its own spoken segment, in the speaker's voice (from the `voices:` header) when known.
        const segs: Segment[] = intro ? [{ text: intro }] : []
        lines.forEach((l, i) => segs.push({ text: l.text, item: i, voice: meta.voices?.[l.speaker] }))
        const ps = withPauses(segs)
        scenes.push({ kind: 'dialogue', title: opt('title'), lines, ...base, say: ps.map((x) => x.text).join(' '), segments: ps }); break
      }
      case 'number': {
        const m = unq(r.head).match(/^([^\d\-+.]*)\s*([-+]?[\d,]*\.?\d+)\s*(.*)$/)
        if (!m) throw new DslError(r.line, 'number needs a value, e.g. "number: 8,760 hours" or "number: $1.2M"')
        const value = parseFloat(m[2].replace(/,/g, '')), decimals = (m[2].split('.')[1] ?? '').length
        const over = r.props.over === 'scene' ? 'scene' as const : num('over', true)
        scenes.push({ kind: 'number', value, decimals, prefix: m[1].trim(), suffix: m[3].trim(), from: num('from'), label: opt('label'), over, ...base }); break
      }
    }
  }
  return { meta, scenes }
}

function setMeta(meta: DocMeta, k: string, v: string, ln: number) {
  if (k === 'theme') { if (v !== 'dark' && v !== 'light') throw new DslError(ln, 'theme must be dark or light'); meta.theme = v }
  else if (k === 'aspect') { if (!(v in ASPECTS)) throw new DslError(ln, `aspect must be one of ${Object.keys(ASPECTS).join(', ')}`); meta.aspect = v as DocMeta['aspect'] }
  else if (k === 'background') { if (!['plain', 'soft', 'grid', 'dots'].includes(v)) throw new DslError(ln, 'background must be plain, soft, grid or dots'); meta.background = v as DocMeta['background'] }
  else if (k === 'icons') { if (!['on', 'off', 'true', 'false'].includes(v)) throw new DslError(ln, 'icons must be on or off'); meta.icons = v === 'on' || v === 'true' }
  else if (k === 'transitions') meta.transitions = parseTransition(v, ln).kind
  else if (k === 'accent') { if (!(v in ACCENTS) && !/^#[0-9a-fA-F]{6}$/.test(v)) throw new DslError(ln, `accent must be one of ${Object.keys(ACCENTS).join(', ')} or a #rrggbb colour`); meta.accent = v }
  else if (k === 'composition') { if (!['editorial', 'centered'].includes(v)) throw new DslError(ln, 'composition must be editorial or centered'); meta.composition = v as DocMeta['composition'] }
  else if (k === 'camera') { if (!['static', 'push', 'pull', 'breathe'].includes(v)) throw new DslError(ln, 'camera must be static, push, pull or breathe'); meta.camera = v as DocMeta['camera'] }
  else if (k === 'look') { if (!['clean', 'film'].includes(v)) throw new DslError(ln, 'look must be clean or film'); meta.look = v as DocMeta['look'] }
  else if (k === 'focus') { if (!['dim', 'blur'].includes(v)) throw new DslError(ln, 'focus must be dim or blur'); meta.focus = v as DocMeta['focus'] }
  else if (k === 'music') { if (!['none', 'tense', 'warm', 'epic', 'calm'].includes(v)) throw new DslError(ln, 'music must be none, tense, warm, epic or calm'); meta.music = v as DocMeta['music'] }
  else if (k === 'sfx') { if (!['on', 'off'].includes(v)) throw new DslError(ln, 'sfx must be on or off'); meta.sfx = v === 'on' }
  else if (k === 'voices') { meta.voices = Object.fromEntries(v.split(',').map((pair) => { const m = pair.trim().match(/^([^=]+)=(.+)$/); if (!m) throw new DslError(ln, 'voices must look like "Ana=kokoro:af_heart, Ben=kokoro:am_michael"'); return [m[1].trim(), m[2].trim()] })) }
  else if (k === 'style') { if (!(v in STYLES)) throw new DslError(ln, `style must be one of ${Object.keys(STYLES).join(', ')}`); meta.style = v }
  else if (k === 'param') {
    if (!/^[A-Za-z_]\w*\s*=\s*-?[\d.]+\s*\[\s*-?[\d.]+\s*\.\.\s*-?[\d.]+\s*\](\s*step\s+[\d.]+)?$/.test(v)) throw new DslError(ln, 'param must look like "name = 3 [2..5] step 1"')
    ;(meta.params ??= []).push(v)
  }
  else (meta as any)[k] = v
}

/** Scenes only (header ignored). Kept for callers that predate headers. */
export function parse(src: string): Scene[] { return parseDocument(src).scenes }
